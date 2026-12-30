import { useLocale } from '../state/locale'
import Icon from './Icon'
import './Quantity.css'

/** The most of one product in one order. The server refuses more. */
export const MAX_QTY = 10

export default function Quantity({ value, stock, onChange }: { value: number; stock: number; onChange: (n: number) => void }) {
  const { t } = useLocale()
  return (
    <div className="qty" role="group" aria-label={t('Quantity', 'मात्रा', '数量')}>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= 1} aria-label={t('Decrease quantity', 'मात्रा घटाएँ', '减少数量')}>
        <Icon name="minus" size={16} strokeWidth={2.2} />
      </button>
      <span key={value} className="tnum" aria-live="polite">
        {value}
      </span>
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= Math.min(MAX_QTY, stock)} aria-label={t('Increase quantity', 'मात्रा बढ़ाएँ', '增加数量')}>
        <Icon name="plus" size={16} strokeWidth={2.2} />
      </button>
    </div>
  )
}
