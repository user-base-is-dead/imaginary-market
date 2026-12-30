import type { StoreBadge } from '../api/types'
import { useLocale } from '../state/locale'
import Icon, { type IconName } from './Icon'
import './StoreBadges.css'

type Marks = { verified: boolean; badges: StoreBadge[] }
type Mark = 'verified' | StoreBadge
const ICONS: Record<Mark, IconName> = { verified: 'verified', admin: 'shieldCheck', official: 'badgeOfficial', premium: 'badgePremium', best: 'badgeBest' }
const marksOf = (s: Marks): Mark[] => [...(s.verified ? (['verified'] as const) : []), ...s.badges]

export function useBadgeNames() {
  const { t } = useLocale()
  return {
    verified: [t('Verified', 'सत्यापित', '已认证'), t('imaginary has checked who runs this store', 'imaginary ने जाँचा है कि यह स्टोर कौन चलाता है', 'imaginary 已核实店铺经营者的身份')],
    admin: [t('Admin store', 'एडमिन स्टोर', '官方管理店铺'), t('Operated by Imaginary Market', 'Imaginary Market द्वारा संचालित', '由 Imaginary Market 运营')],
    official: [t('Official seller', 'आधिकारिक विक्रेता', '官方卖家'), t('Run by the brand itself or its own partner', 'ब्रांड खुद या उसका पार्टनर चलाता है', '由品牌方或其授权伙伴经营')],
    premium: [t('Premium seller', 'प्रीमियम विक्रेता', '优选卖家'), t('Picked by imaginary for its good service', 'अच्छी सेवा के लिए imaginary ने चुना है', '因服务优质由 imaginary 选出')],
    best: [t('Best seller', 'बेस्ट सेलर', '热销卖家'), t('One of the stores that sell the most here', 'यहाँ सबसे ज़्यादा बेचने वाले स्टोर में से एक', '本站销量领先的店铺之一')],
  } satisfies Record<Mark, [string, string]>
}

/** A store's marks as small icons after its name: the tick and its highest badge. */
export default function StoreBadges({ store, size = 15 }: { store: Marks; size?: number }) {
  const names = useBadgeNames()
  const marks = marksOf(store)
  if (!marks.length) return null
  return (
    <span className="marks">
      {marks.slice(0, store.verified ? 2 : 1).map((m) => (
        <Icon key={m} name={ICONS[m]} size={size} className={'mark mark--' + m} title={names[m][0]} />
      ))}
    </span>
  )
}

/** Every mark with its name, for the store's own page. Nothing at all for a store without one. */
export function BadgeList({ store }: { store: Marks }) {
  const names = useBadgeNames()
  const marks = marksOf(store)
  if (!marks.length) return null
  return (
    <ul className="badges">
      {marks.map((m) => (
        <li key={m} className={'mark--' + m} title={names[m][1]}>
          <Icon name={ICONS[m]} size={16} />
          {names[m][0]}
        </li>
      ))}
    </ul>
  )
}
