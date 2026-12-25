export interface ChatUser {
  id: string
  username: string
  displayName: string
  bio: string
  photo: string | null
  muted: boolean
  staff: boolean
}
export function currentUser(): Promise<ChatUser>
