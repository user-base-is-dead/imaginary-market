import { Link } from 'react-router'
import { profileApi } from '../api'
import { avatarTone } from '../lib/avatarTone'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import Photo, { Face, PhotoButton } from './Photo'
import './ProfileCard.css'

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

/**
 * Who I am: background, photo, name. The same on the profile and in Chats' Settings, where it opens My profile.
 * `edit`: on My profile itself, the one place where the photos are changed.
 */
export default function ProfileCard({ edit = false }: { edit?: boolean }) {
  const { t } = useLocale()
  const user = useStore().me?.user
  if (!user) return null
  const inside = (
    <>
      <div className="cover profile__cover">
        {user.cover && <Photo sources={[user.cover]} />}
        {edit && <PhotoButton
          wide
          photo={user.cover}
          title={t('Background', 'बैकग्राउंड', '背景图')}
          label={t('Background', 'बैकग्राउंड', '背景图')}
          save={(f) => profileApi.savePhoto('cover', f)}
          remove={() => profileApi.removePhoto('cover')}
        />}
      </div>
      <div className="profile__avatar" style={user.avatar ? undefined : { background: avatarTone(user.name), color: '#fff' }}>
        <Face src={user.avatar}>
          <span aria-hidden="true">{initials(user.name)}</span>
        </Face>
        {edit && <PhotoButton
          photo={user.avatar}
          title={t('Profile photo', 'प्रोफ़ाइल फ़ोटो', '头像')}
          label={user.avatar ? t('Change photo', 'फ़ोटो बदलें', '更换头像') : t('Add a photo', 'फ़ोटो जोड़ें', '添加头像')}
          save={(f) => profileApi.savePhoto('avatar', f)}
          remove={() => profileApi.removePhoto('avatar')}
        />}
      </div>
      <span className="profile__name">{user.name}</span>
      {edit ? (
        <Link className="profile__handle" to={`/u/${user.username}`} title={t('See how others see you', 'देखें दूसरों को आप कैसे दिखते हैं', '查看别人看到的你')}>
          @{user.username}
        </Link>
      ) : (
        <span className="profile__handle">@{user.username}</span>
      )}
    </>
  )
  return edit ? (
    <section className="panel profile__card">{inside}</section>
  ) : (
    <Link className="panel profile__card" to={user.guest ? '/account' : '/profile/details'}>
      {inside}
    </Link>
  )
}
