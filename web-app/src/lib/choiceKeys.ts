import type { KeyboardEvent } from 'react'

/** The selected button is the group's Tab stop. Arrows select via the same action as a click. */
export function choiceKeys(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof HTMLButtonElement)) return
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return

  const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button:is([role="radio"], [role="tab"]):enabled'))
  const current = options.indexOf(event.target)
  if (current < 0) return

  event.preventDefault()
  const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (current + step + options.length) % options.length
  if (next !== current) {
    options[next].focus()
    options[next].click()
  }
}
