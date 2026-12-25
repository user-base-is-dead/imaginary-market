import type { ReactNode } from 'react'
import Icon, { type IconName } from './Icon'
import './Fold.css'

/** A panel that stays closed until clicked, for options that should not be out in the open. */
export default function Fold({
  icon,
  title,
  note,
  children,
  open,
  onToggle,
}: {
  icon: IconName
  title: string
  note: string
  children: ReactNode
  /** pass both to open it from outside */
  open?: boolean
  onToggle?: (open: boolean) => void
}) {
  return (
    <details className="panel fold" open={open} onToggle={(e) => onToggle?.(e.currentTarget.open)}>
      <summary>
        <Icon name={icon} />
        <span className="fold__text">
          <b>{title}</b>
          <small>{note}</small>
        </span>
        <Icon name="chevronDown" className="fold__chev" />
      </summary>
      <div className="fold__body">{children}</div>
    </details>
  )
}
