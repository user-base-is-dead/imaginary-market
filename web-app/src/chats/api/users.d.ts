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
export function saveBio(bio: string): Promise<ChatUser>
export function getPrivacy(): Promise<{ showLastSeen: boolean }>
export function setPrivacy(showLastSeen: boolean): Promise<{ showLastSeen: boolean }>
