import { useMemo, useState } from 'react'
import { encode } from 'uqr'
import Icon from './Icon'
import './PayParts.css'

/** A QR code drawn as one path, so it stays sharp at any size. */
export function Qr({ text, label }: { text: string; label: string }) {
  const { size, d } = useMemo(() => {
    const qr = encode(text, { border: 3, ecc: 'M' })
    return { size: qr.size, d: qr.data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('') }
  }, [text])
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <path d={d} />
    </svg>
  )
}

export function CopyButton({ label, value, copy, copied }: { label: string; value: string; copy: string; copied: string }) {
  const [done, setDone] = useState(false)
  const act = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setDone(true)
      window.setTimeout(() => setDone(false), 1800)
    } catch {
      window.prompt(copy, value)
    }
  }
  return (
    <button type="button" onClick={act} aria-label={`${copy}: ${label}`}>
      <Icon name={done ? 'check' : 'copy'} size={16} /> <span aria-live="polite">{done ? copied : copy}</span>
    </button>
  )
}

/** One value to copy exactly: an amount or an address. */
export function CopyRow({ label, value, shown, copy, copied, strong }: { label: string; value: string; shown?: string; copy: string; copied: string; strong?: boolean }) {
  return (
    <div className={'copyrow' + (strong ? ' copyrow--strong' : '')}>
      <div>
        <small>{label}</small>
        <b>{shown ?? value}</b>
      </div>
      <CopyButton label={label} value={value} copy={copy} copied={copied} />
    </div>
  )
}
