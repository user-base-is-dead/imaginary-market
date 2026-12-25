/** Keeps the number of waiting messages right for as long as somebody is signed in. */
export function useUnreadFeed(userId: string | undefined, onSignedOut: () => void): void
export function useUnread(): number
export function setUnread(count: number): void
