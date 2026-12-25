import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { num } from '../lib/format'
import './StatusTabs.css'

/**
 * The chosen tab, kept in ?tab=. Without one it is the most urgent tab that has something in it.
 * That choice is made once, when the list first arrives, so an action never moves the reader away.
 */
export function useStatusTab<K extends string>(urgency: readonly K[], counts: Record<K, number> | null) {
  const [params, setParams] = useSearchParams()
  const [first, setFirst] = useState<K>()
  if (counts && first === undefined) setFirst(urgency.find((k) => counts[k] > 0) ?? urgency[0])
  const asked = params.get('tab') as K
  const tab: K = urgency.includes(asked) ? asked : (first ?? urgency[0]!)
  const choose = (k: K) =>
    setParams(
      (p) => {
        p.set('tab', k)
        return p
      },
      { replace: true },
    )
  return [tab, choose] as const
}

/** Pills with counts, always all shown and in the same order. */
export default function StatusTabs<K extends string>({
  label,
  tabs,
  active,
  onChange,
}: {
  label: string
  tabs: { key: K; name: string; count: number }[]
  active: K
  onChange: (k: K) => void
}) {
  return (
    <div className="ptabs" role="group" aria-label={label}>
      {tabs.map((s) => (
        <button key={s.key} type="button" className={'chip ptabs__pill' + (s.count ? '' : ' is-empty')} aria-pressed={s.key === active} onClick={() => onChange(s.key)}>
          {s.name}
          <span className="tnum">{num(s.count)}</span>
        </button>
      ))}
    </div>
  )
}
