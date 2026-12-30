import { etaName, MOST, readEta, writeEta, type Unit } from '../lib/eta'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import './DeliveryTime.css'

const QUICK: [number, Unit][] = [
  [10, 'min'],
  [30, 'min'],
  [1, 'hour'],
  [6, 'hour'],
  [24, 'hour'],
  [3, 'day'],
]

/** Sets how fast the seller sends, like a timer. Nothing is typed, and it may stay off. */
export default function DeliveryTime({ value, onChange }: { value: string; onChange: (eta: string) => void }) {
  const { t } = useLocale()
  const now = readEta(value)
  const units: [Unit, string][] = [
    ['min', t('Minutes', 'मिनट', '分钟')],
    ['hour', t('Hours', 'घंटे', '小时')],
    ['day', t('Days', 'दिन', '天')],
  ]
  const set = (n: number, unit: Unit) => onChange(writeEta(Math.min(MOST[unit], Math.max(1, n)), unit))
  const step = now?.unit === 'min' ? 5 : 1
  return (
    <div className="dtime" role="group" aria-label={t('How fast will you send it?', 'आप कितनी जल्दी भेजेंगे?', '多久能发货？')}>
      <div className="dtime__quick">
        <button type="button" aria-pressed={!now} onClick={() => onChange('')}>
          {t('No set time', 'कोई तय समय नहीं', '不设时间')}
        </button>
        {QUICK.map(([n, unit]) => (
          <button key={unit + n} type="button" aria-pressed={now?.n === n && now.unit === unit} onClick={() => set(n, unit)}>
            {etaName(n, unit, t)}
          </button>
        ))}
      </div>
      {now && (
        <div className="dtime__exact">
          <div className="dtime__dial">
            <button type="button" aria-label={t('Less time', 'कम समय', '减少时间')} disabled={now.n <= 1} onClick={() => set(now.n > step ? now.n - step : now.n - 1, now.unit)}>
              <Icon name="minus" size={18} strokeWidth={2.2} />
            </button>
            <output key={value} aria-live="polite" className="tnum">
              {now.n}
            </output>
            <button type="button" aria-label={t('More time', 'ज़्यादा समय', '增加时间')} disabled={now.n >= MOST[now.unit]} onClick={() => set(now.n < step ? step : now.n + step, now.unit)}>
              <Icon name="plus" size={18} strokeWidth={2.2} />
            </button>
          </div>
          <div className="dtime__units" role="radiogroup" aria-label={t('Unit', 'इकाई', '单位')}>
            {units.map(([unit, name]) => (
              <button key={unit} type="button" role="radio" aria-checked={now.unit === unit} onClick={() => set(now.n, unit)}>
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
