/** Keeps the number of waiting messages right, and says when my own name, photo or payout wallet changed on any device, for as long as somebody is signed in. */
export function useUnreadFeed(userId: string | undefined, onSignedOut: () => void, onMeChanged: () => void): void
export function useUnread(): number
export function setUnread(count: number): void
