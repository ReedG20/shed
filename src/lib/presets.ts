export type Preset = {
  id: string
  label: string
  detail: string
  prompt: string
}

/** One tap questions. The label is what the user sees in the chat. */
export const PRESETS: Preset[] = [
  {
    id: "overview",
    label: "What’s going on here?",
    detail: "The harmony, the hands and the one big idea",
    prompt:
      "What's going on here? Give me the overview of this passage: write in the chord changes with set_chords, then mark the two to four things that make it sound the way it does (left hand, right hand, and how they fit). Finish with the single idea most worth stealing.",
  },
  {
    id: "voicings",
    label: "Explain the voicings",
    detail: "Each shape, its degrees and its family",
    prompt:
      "Explain the voicings. Highlight each distinctive voicing, label its notes with their degrees over the chord, and tell me which voicing family it comes from and when I would reach for it.",
  },
  {
    id: "line",
    label: "Where does this line come from?",
    detail: "Scales, arpeggios, enclosures and vocabulary",
    prompt:
      "Where does the improvised line come from? Break the melodic line into its building blocks (arpeggios, scale runs, enclosures, approach notes, blues language, motifs), mark each on the music, and label the target notes.",
  },
  {
    id: "leading",
    label: "Show the voice leading",
    detail: "Follow the guide tones from chord to chord",
    prompt:
      "Show me the voice leading. Use arrows to follow the guide tones and inner voices from chord to chord, and point out where a voice moves by step, holds, or resolves in a surprising way.",
  },
  {
    id: "rhythm",
    label: "What makes it swing?",
    detail: "Phrasing, placement, accents and space",
    prompt:
      "What is happening rhythmically? Look at phrase starts and ends, syncopation, accents, how the left hand comps against the right, and where there is space. Mark the clearest examples.",
  },
  {
    id: "practice",
    label: "What should I practise?",
    detail: "Playable exercises built from this passage",
    prompt:
      "What should I practise from this passage? Pick the one or two most transferable ideas, mark where they happen, and write an exercise for each with add_exercise that I can take through all twelve keys.",
  },
]
