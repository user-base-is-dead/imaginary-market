import { useSyncExternalStore, type ReactNode } from 'react'
import { useProfileMenu } from '../lib/profileMenu'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { BesideBack } from './Back'
import Menu from './Menu'
import ProfileCard from './ProfileCard'
import '../pages/Profile.css'

const wide = typeof window === 'undefined' ? null : window.matchMedia('(min-width: 960px)')
const watchWide = (heard: () => void) => {
  wide?.addEventListener('change', heard)
  return () => wide?.removeEventListener('change', heard)
}

/**
 * Shared by the profile's pages. On a phone the profile is a list of folders and each opens as a page of its own; a wide
 * screen keeps the list on the left. Chats' Settings show the same card and list;
 * the Android app draws its own copy (SettingsScreen.kt), to be changed along with lib/profileMenu.
 */
export default function ProfileShell({ title, home, children }: { title: string; home?: boolean; children: ReactNode }) {
  const { t } = useLocale()
  const { me } = useStore()
  const beside = useSyncExternalStore(watchWide, () => wide!.matches, () => true)
  const groups = useProfileMenu()
  if (!me?.user) return null

  return (
    <main id="main" className={'container page profile' + (home ? ' is-home' : '')}>
      {!home && (
        <BesideBack>
          <h1 className="profile__title">{title}</h1>
        </BesideBack>
      )}
      <div className="profile__side">
        <ProfileCard />
        <Menu groups={groups} label={t('Your profile', 'आपकी प्रोफ़ाइल', '我的资料')} replace={beside} />
      </div>
      <div className="profile__main">{children}</div>
    </main>
  )
}
