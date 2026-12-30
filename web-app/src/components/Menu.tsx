import type { CSSProperties, ReactNode } from 'react'
import { NavLink } from 'react-router'
import Icon, { iconColor, type IconName } from './Icon'
import './Menu.css'

export interface MenuRow {
  icon: IconName
  name: string
  /** a page of ours, or what to do instead */
  to?: string
  act?: () => void
  /** `act` opens a page */
  opens?: boolean
  /** a short word at the end of the line */
  value?: ReactNode
  danger?: boolean
}

export interface MenuGroup {
  title?: string
  rows: MenuRow[]
}

/** Folders of options, one line each: what is inside shows only after opening one. */
export default function Menu({ groups, label, replace }: { groups: MenuGroup[]; label: string; replace?: boolean }) {
  return (
    <nav className="menu" aria-label={label}>
      {groups.map(({ title, rows }, i) => (
        <section key={i} aria-label={title}>
          {title && <h2 className="menu__title">{title}</h2>}
          <div className="panel menu__group">
          {rows.map((r) => {
            const inside = (
              <>
                <span className="icon-tile" style={{ '--ic': iconColor(r.icon) } as CSSProperties}>
                  <Icon name={r.icon} size={19} />
                </span>
                <span className="menu__name">{r.name}</span>
                {r.value != null && <span className="menu__value">{r.value}</span>}
                {(r.to || r.opens) && <Icon name="chevronRight" size={16} className="menu__go" />}
              </>
            )
            return r.to ? (
              <NavLink key={r.name} to={r.to} replace={replace && /^\/(profile|account)/.test(r.to)} className="menu__row">
                {inside}
              </NavLink>
            ) : (
              <button key={r.name} type="button" className={'menu__row' + (r.danger ? ' is-danger' : '')} onClick={r.act}>
                {inside}
              </button>
            )
          })}
          </div>
        </section>
      ))}
    </nav>
  )
}
