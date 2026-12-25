import { HeadphonesIcon } from "@hugeicons/core-free-icons"
import { Icon } from "./Icon"
import { setup, useStore } from "./store"

/** Offered wherever transcription is needed but not installed yet. */
export function Setup() {
  const engine = useStore((s) => s.engine)
  if (engine.ready) return null
  return (
    <div className="setup">
      <Icon icon={HeadphonesIcon} size={20} />
      <div>
        <b>
          {engine.installing
            ? engine.label || "Setting up"
            : "Set up transcription"}
        </b>
        <small>
          {engine.error ??
            (engine.installing
              ? "You can keep listening while this finishes."
              : "Transkun V2 and Dettato 2.0.1 run on this Mac. About 1 GB, once.")}
        </small>
        {engine.installing && <progress value={engine.value || undefined} />}
      </div>
      {!engine.installing && (
        <button className="solid" onClick={() => void setup()}>
          {engine.error ? "Try again" : "Set up"}
        </button>
      )}
    </div>
  )
}
