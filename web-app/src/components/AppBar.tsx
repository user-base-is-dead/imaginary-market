import { useSyncExternalStore } from 'react'
import { shownTitle, watchTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'
import { useBack } from './Back'
import { SupportButton } from './Header'
import Icon from './Icon'
import './AppBar.css'

/** In the Android app a page inside the shop has the app's own bar: back, its name, support. The site's header is for the front page and browsing. */
export default function AppBar() {
  const { t } = useLocale()
  const back = useBack()
  const title = useSyncExternalStore(watchTitle, shownTitle, () => '')
  return (
    <header className="appbar">
      <button type="button" className="appbar__back" aria-label={t('Back', 'वापस', '返回')} onClick={back}>
        <Icon name="arrowRight" size={22} strokeWidth={2} />
      </button>
      <strong key={title}>{title}</strong>
      <SupportButton />
    </header>
  )
}

/** Pages for browsing keep the search box and the categories. */
export const hasAppBar = (path: string) => !/^\/(($)|(c|search|deals|popular|following)(\/|$))/.test(path)
