import type { ModelId } from "./lib/types"

export const MODELS: Record<ModelId, { name: string; detail: string }> = {
  transkun: { name: "Transkun V2", detail: "Measures touch and pedal" },
  dettato: {
    name: "Dettato 2.0.1",
    detail: "Can pick the piano out of a band",
  },
}
