import type { Note, PracticeDay, PracticeLog, Recording } from "./lib/types"

export type MenuItem = {
  label: string
  id?: string
  checked?: boolean
  enabled?: boolean
  sublabel?: string
  header?: boolean
  accelerator?: string
  children?: MenuItem[]
}
export type ClaudeModel = {
  value: string
  name: string
  detail: string
  efforts: string[]
}
export type ClaudeStatus = {
  installed: boolean
  signedIn: boolean
  plan?: string
}
export type AskRequest = {
  id: string
  prompt: string
  /** What Claude sees, and starts a rewrite from. */
  notes: Note[]
  /** The next free numbers for a version and for a note Claude adds. */
  nextVersion: number
  nextNote: number
  start: number
  end: number
  marks: number
  session?: string
  model?: string
  effort?: string
}
export type AskResult = {
  session?: string
  error?: string
  stopped?: boolean
  lost?: boolean
}
export type ShedEvent = { type: string } & Record<string, unknown>

declare global {
  interface Window {
    shed: {
      list(): Promise<Recording[]>
      save(recording: Recording): Promise<void>
      add(
        job: string,
        source: { url: string } | { path: string }
      ): Promise<Recording | null>
      cancel(job: string): Promise<void>
      trash(id: string): Promise<void>
      reveal(id: string): Promise<void>
      choose(): Promise<string | null>
      transcribe(
        job: string,
        recording: Recording,
        request: { start: number; end: number; model: string }
      ): Promise<{
        notes: [number, number, number, number][]
        pedals: [number, number][]
        beats: number[]
        downbeats: number[]
        seconds: number
      }>
      engine(): Promise<{ ready: boolean; installing: boolean }>
      setup(): Promise<void>
      claudeStatus(): Promise<ClaudeStatus>
      models(): Promise<ClaudeModel[]>
      ask(request: AskRequest): Promise<AskResult>
      stop(id: string): Promise<void>
      practice(): Promise<PracticeLog>
      practiced(day: string, change: PracticeDay): Promise<PracticeLog>
      export(name: string, bytes: Uint8Array): Promise<boolean>
      print(name: string): Promise<boolean>
      openLink(href: string): Promise<void>
      /** The version waiting to be installed, if any. */
      update(): Promise<string | null>
      restart(): Promise<void>
      glass(
        rect: {
          x: number
          y: number
          width: number
          height: number
          radius: number
          dark: boolean
        } | null
      ): Promise<boolean>
      path(file: File): string
      openSettings(): void
      menu(items: MenuItem[]): Promise<string | null>
      on(callback: (event: ShedEvent) => void): () => void
    }
  }
}
