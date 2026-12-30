import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { StoreBadge } from '../api/types'
import { useLocale } from '../state/locale'
import Icon, { type IconName } from './Icon'
import './StoreBadges.css'

type Marks = { verified: boolean; badges: StoreBadge[] }
type Mark = 'verified' | StoreBadge
const ICONS: Record<Mark, IconName> = { verified: 'verified', admin: 'shieldCheck', official: 'badgeOfficial', premium: 'badgePremium', best: 'badgeBest' }
/** The shield is green elsewhere. */
const hue = (m: Mark) => (m === 'admin' ? ({ '--ic': '#2563eb' } as CSSProperties) : undefined)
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
        <Icon key={m} name={ICONS[m]} size={size} className={'mark mark--' + m} style={hue(m)} title={names[m][0]} />
      ))}
    </span>
  )
}

/** Every mark of a store, beside its name. A press, or the mouse over one, says below it what it means. */
export function BadgeList({ store, size = 20 }: { store: Marks; size?: number }) {
  const marks = marksOf(store)
  if (!marks.length) return null
  return (
    <span className="marks marks--told">
      {marks.map((m) => (
        <Told key={m} mark={m} size={size} />
      ))}
    </span>
  )
}

function Told({ mark, size }: { mark: Mark; size: number }) {
  const [name, why] = useBadgeNames()[mark]
  const button = useRef<HTMLButtonElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!open) return
    const [at, box] = [button.current!.getBoundingClientRect(), tip.current!]
    const wide = document.documentElement.clientWidth
    box.style.left = Math.max(8, Math.min(at.left + at.width / 2 - box.offsetWidth / 2, wide - box.offsetWidth - 8)) + 'px'
    box.style.top = at.bottom + 8 + 'px'
    const close = () => setOpen(false)
    const outside = (e: Event) => !button.current?.contains(e.target as Node) && close()
    window.addEventListener('scroll', close, { passive: true, capture: true })
    document.addEventListener('pointerdown', outside)
    return () => {
      window.removeEventListener('scroll', close, { capture: true })
      document.removeEventListener('pointerdown', outside)
    }
  }, [open])
  return (
    <>
      <button
        ref={button}
        type="button"
        className={'mark mark--' + mark}
        aria-label={name}
        aria-expanded={open}
        onClick={(e) => setOpen(e.detail === 0 || !matchMedia('(hover: hover)').matches ? !open : true)}
        onPointerEnter={(e) => e.pointerType === 'mouse' && setOpen(true)}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setOpen(false)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      >
        <Icon name={ICONS[mark]} size={size} style={hue(mark)} />
      </button>
      {open &&
        createPortal(
          <span ref={tip} role="tooltip" className="mark-tip">
            <b>{name}</b>
            {why}
          </span>,
          document.body,
        )}
    </>
  )
}
