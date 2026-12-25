export interface Listener {
  /** whose connection it is; the one listener that knows it says so */
  userId?: string
  onEvent?: (event: string, data: unknown) => void
  onReady?: () => void
  onSignedOut?: () => void
}
export function connectRealtime(listener: Listener): { send(event: string, data: unknown): void; close(): void }
