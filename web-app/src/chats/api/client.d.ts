export class ApiError extends Error {
  /** 0 when the server could not be reached */
  status: number
  code: string
}
/** Called when the server says this browser is not signed in any more. */
export function onSignedOut(handler: () => void): void
