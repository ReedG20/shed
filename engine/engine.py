"""Shed's transcription engine.

A long-lived worker: one JSON request per stdin line, JSON events on stdout.
Models load on first use and stay warm until the app closes the pipe.
"""
import contextlib
import json
import os
import sys
import time
import traceback

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")

# Libraries print progress bars and notices. Keep stdout for the protocol.
PROTOCOL = os.fdopen(os.dup(1), "w", buffering=1)
os.dup2(2, 1)

import numpy as np  # noqa: E402

PIANO_PROGRAMS = range(0, 8)  # grand, electric and other struck/plucked keyboards
KEEP_BEFORE = 0.12  # a selection is drawn by hand, so be forgiving at both edges
KEEP_AFTER = 0.05
MODELS = {}


def send(**message):
    PROTOCOL.write(json.dumps(message) + "\n")


def device():
    import torch

    return "mps" if torch.backends.mps.is_available() else "cpu"


def cached(name, build):
    if name not in MODELS:
        MODELS[name] = build()
    return MODELS[name]


def load_transkun():
    import importlib.resources as resources

    import moduleconf
    import torch

    folder = resources.files("transkun") / "pretrained"
    conf = moduleconf.parseFromFile(str(folder / "2.0.conf"))
    model = conf["Model"].module.TransKun(conf=conf["Model"].config)
    # The checkpoint ships inside the pinned package and predates weights_only.
    state = torch.load(str(folder / "2.0.pt"), map_location="cpu", weights_only=False)
    model.load_state_dict(state.get("best_state_dict", state.get("state_dict")), strict=False)
    return model.to(os.environ.get("SHED_TRANSKUN_DEVICE") or device()).eval()


def load_dettato():
    from dettato.evidence import EvidenceRepairer
    from dettato.grouper import Grouper
    from dettato.pipeline import Dettato
    from dettato.transcriber import Transcriber

    d = device()
    # Piano only: the drum model is never needed, so it is never downloaded.
    return Dettato(
        Transcriber.from_pretrained(d), EvidenceRepairer.from_pretrained(d),
        Grouper.from_pretrained(d), None, d,
    )


def load_beats():
    from beat_this.inference import Audio2Beats

    # The university server that hosts this checkpoint drops lookups at times.
    for wait in (1, 3, 6, 0):
        try:
            return Audio2Beats(checkpoint_path="final0", device=device())
        except ValueError:
            if not wait:
                raise RuntimeError("The beat tracker could not be downloaded. Check your connection and try again.")
            time.sleep(wait)


def transkun(audio, rate, progress):
    import torch

    model = cached("transkun", load_transkun)
    if rate != model.fs:
        import soxr

        audio = soxr.resample(audio, rate, model.fs)
    hop = model.segmentHopSizeInSecond
    size = model.segmentSizeInSecond
    steps = max(1, int(np.ceil((len(audio) / model.fs + 2 * (size - hop)) / hop)))
    original = model.transcribeFrames
    done = [0]

    def counted(*args, **kwargs):
        result = original(*args, **kwargs)
        done[0] += 1
        progress(min(1.0, done[0] / steps))
        return result

    model.transcribeFrames = counted
    try:
        with torch.no_grad():
            x = torch.from_numpy(audio.astype(np.float32)).to(next(model.parameters()).device)
            events = model.transcribe(x)
    finally:
        del model.transcribeFrames
    notes, pedals = [], []
    for e in events:
        if e.pitch > 0:
            notes.append([float(e.start), float(e.end), int(e.pitch), int(e.velocity)])
        elif -e.pitch == 64:
            pedals.append([float(e.start), float(e.end)])
    return notes, pedals


def dettato(audio, rate, band, progress):
    import soxr

    model = cached("dettato", load_dettato)
    progress(0.1)
    mono = audio.mean(1).astype(np.float32)
    x = soxr.resample(mono, rate, 16000).astype(np.float32)
    repaired, _, _, groups, _ = model.pitched(x)
    progress(0.95)
    if band:
        # Keep the keyboard tracks and leave the bass, horns and guitar out.
        rows = [n for g in groups if int(g["program"]) in PIANO_PROGRAMS for n in g["notes"]]
        rows = [[float(on), float(off), int(pitch)] for on, off, pitch, *_ in rows]
    else:
        # Everything is the piano, whatever the grouper calls it.
        rows = [
            [float(on), float(max(off, on + 0.03)), int(pitch)]
            for on, off, pitch in zip(repaired["onset"], repaired["offset"], repaired["pitch"])
        ]
    return loudness(mono, rate, rows), []


def loudness(mono, rate, rows):
    """Dettato reports confidence, not dynamics. Read each strike from the audio.

    Compare energy at the first partials just after the onset with just before
    it, then spread the result over a normal playing range of velocities.
    """
    if not rows:
        return []
    size = int(rate * 0.064)
    window = np.hanning(size)
    freqs = np.fft.rfftfreq(size, 1 / rate)

    def level(at, pitch):
        a = int(at * rate)
        chunk = mono[max(0, a):max(0, a) + size]
        if a < 0 or len(chunk) < size:
            chunk = np.pad(chunk, (0, size - len(chunk)))
        spectrum = np.abs(np.fft.rfft(chunk * window))
        f0 = 440 * 2 ** ((pitch - 69) / 12)
        total = 0.0
        for partial, weight in ((1, 1.0), (2, 0.7), (3, 0.4)):
            bin_ = int(np.searchsorted(freqs, f0 * partial))
            if bin_ >= len(spectrum) - 1:
                break
            total += weight * spectrum[max(0, bin_ - 1):bin_ + 2].max()
        return total

    raw = np.array([
        max(level(on + 0.01, p) - 0.6 * level(on - 0.07, p), 1e-6) for on, _, p in rows
    ])
    db = 20 * np.log10(raw)
    low, high = np.percentile(db, [3, 97])
    scaled = np.clip((db - low) / max(high - low, 9.0), 0, 1)
    return [[*row, int(round(30 + 78 * v))] for row, v in zip(rows, scaled)]


def beats(audio, rate):
    found, downs = cached("beats", load_beats)(audio.mean(1).astype(np.float32), rate)
    return [float(b) for b in found], [float(b) for b in downs]


def tidy(notes):
    """One key cannot sound twice at once. Clip overlaps and drop duplicates."""
    notes.sort(key=lambda n: (n[2], n[0]))
    result = []
    for note in notes:
        last = result[-1] if result else None
        if last and last[2] == note[2]:
            if note[0] - last[0] < 0.03:
                last[1] = max(last[1], note[1])
                last[3] = max(last[3], note[3])
                continue
            last[1] = min(last[1], note[0])
        result.append(note)
    return sorted(result, key=lambda n: (n[0], n[2]))


def transcribe(request):
    import soundfile

    key = request["id"]
    audio, rate = soundfile.read(request["wav"], dtype="float32", always_2d=True)
    offset = float(request["offset"])  # recording time of the first sample
    start, end = float(request["start"]), float(request["end"])
    name = request["model"]
    warm = name in MODELS
    send(id=key, event="progress", stage="loading" if not warm else "notes", value=0.02)
    # A little context lets the model hear notes already ringing at the edge.
    first = max(0, int((start - 2.0 - offset) * rate))
    last = min(len(audio), int((end + 3.0 - offset) * rate))
    part, at = audio[first:last], offset + first / rate
    began = time.time()

    def progress(value):
        send(id=key, event="progress", stage="notes", value=0.08 + 0.8 * value)

    if name == "transkun":
        notes, pedals = transkun(part, rate, progress)
    elif name == "dettato":
        notes, pedals = dettato(part, rate, bool(request.get("band")), progress)
    else:
        raise ValueError("Unknown model " + str(name))
    notes = [[on + at, off + at, p, v] for on, off, p, v in notes]
    notes = [
        [round(on, 4), round(min(off, end + 1.5), 4), p, max(1, min(127, v))]
        for on, off, p, v in notes
        if start - KEEP_BEFORE <= on < end + KEEP_AFTER and off > start and 21 <= p <= 108
    ]
    pedals = [
        [round(max(a + at, start), 4), round(min(b + at, end), 4)]
        for a, b in pedals if b + at > start and a + at < end
    ]
    seconds = time.time() - began
    beat, down = [], []
    if request.get("beats", True):
        send(id=key, event="progress", stage="beats", value=0.92)
        try:
            beat, down = beats(audio, rate)
        except Exception:
            # Barlines are a convenience. Never lose the notes over them.
            traceback.print_exc()
    send(
        id=key, event="done", notes=tidy(notes), pedals=pedals,
        beats=[round(b + offset, 4) for b in beat],
        downbeats=[round(b + offset, 4) for b in down], seconds=round(seconds, 2),
    )


def prepare(request):
    """Download weights during setup, so the first transcription is quick."""
    steps = [("transkun", load_transkun), ("dettato", load_dettato), ("beats", load_beats)]
    for i, (name, build) in enumerate(steps):
        send(id=request["id"], event="progress", stage=name, value=i / len(steps))
        cached(name, build)
    send(id=request["id"], event="done")


def main():
    send(event="ready")
    for line in sys.stdin:
        request = {}
        try:
            request = json.loads(line)
            {"transcribe": transcribe, "prepare": prepare}[request["cmd"]](request)
        except Exception as error:
            traceback.print_exc()
            send(id=request.get("id"), event="error", message=str(error) or type(error).__name__)


if __name__ == "__main__":
    with contextlib.suppress(BrokenPipeError, KeyboardInterrupt):
        main()
