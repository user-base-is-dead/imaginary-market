import type { UserHit } from '../api/types'
import { avatarInitials, avatarTone } from '../lib/avatarTone'
import { useStore } from '../state/store'
import { Face } from './Photo'

// Only the signed-in person can use their private display name on public pages.
export default function AccountAvatar({ user, className }: { user: UserHit; className: string }) {
  const me = useStore().me?.user
  const own = me?.username === user.username ? me : null
  const name = own?.name || user.username
  const photo = own ? own.avatar : user.avatar
  return (
    <span className={className} style={photo ? undefined : { background: avatarTone(name), color: '#fff' }}>
      <Face src={photo}>{avatarInitials(name)}</Face>
    </span>
  )
}
