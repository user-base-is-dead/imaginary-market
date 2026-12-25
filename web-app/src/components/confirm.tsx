import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './confirm.css'

/*
 * The site's own confirmation box, used instead of the browser's
 * window.confirm() popup everywhere (shop and admin).
 *
 *   if (!(await ask('Remove this slide?'))) return
 *   if (await ask({ title: 'Delete category?', body: '…', confirm: 'Delete', danger: true })) …
 *
 * It returns a promise, so it can be called from any click handler without a provider.
 */

export interface AskOptions {
  title: string
  body?: string
  confirm?: string
  cancel?: string
  /** red confirm button for deleting / removing */
  danger?: boolean
  /** a second thing to do, between the two buttons */
  other?: string
  /** asks for a few words too; this is the label of the field */
  reason?: string
}

type Answer = boolean | 'other' | { reason: string }

export const ask = (input: string | AskOptions) => open(typeof input === 'string' ? { title: input } : input).then((a) => a === true)
/** Like ask(), with a second button: answers true, 'other' or false. */
export const askEither = (input: AskOptions & { other: string }) => open(input)

/** Like ask(), with a text field that must be filled in: answers what was typed, or null when cancelled. */
export const askReason = (input: AskOptions & { reason: string }) => open(input).then((a) => (typeof a === 'object' ? a.reason : null))

function open(opts: AskOptions): Promise<Answer> {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  return new Promise((resolve) => {
    const done = (ok: Answer) => {
      resolve(ok)
      // Let the closing animation finish before removing the box.
      window.setTimeout(() => {
        root.unmount()
        host.remove()
      }, 120)
    }
    root.render(<AskBox {...opts} done={done} />)
  })
}

/** For messages built with a "danger" wording, e.g. deletes. */
export const askDanger = (title: string, body?: string, confirm = 'Delete') => ask({ title, body, confirm, danger: true })

function AskBox({ title, body, confirm = 'OK', cancel = 'Cancel', danger, other, reason, done }: AskOptions & { done: (ok: Answer) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const answered = useRef(false)
  const [words, setWords] = useState('')
  const short = reason !== undefined && words.trim().length < 3
  const finish = (ok: Answer) => {
    if (answered.current) return
    answered.current = true
    ref.current?.close()
    done(ok)
  }
  useEffect(() => {
    const d = ref.current
    if (!d) return
    d.showModal()
    // Escape key closes as "cancel".
    const onCancel = (e: Event) => {
      e.preventDefault()
      finish(false)
    }
    d.addEventListener('cancel', onCancel)
    return () => d.removeEventListener('cancel', onCancel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <dialog
      ref={ref}
      className="ask"
      aria-labelledby="ask-title"
      onClick={(e) => {
        // A click on the dimmed backdrop cancels.
        if (e.target === e.currentTarget) finish(false)
      }}
    >
      <div className="ask__box">
        <h2 id="ask-title">{title}</h2>
        {body && <p>{body}</p>}
        {reason !== undefined && (
          <label className="ask__reason">
            {reason}
            <textarea rows={2} maxLength={300} value={words} onChange={(e) => setWords(e.target.value)} autoFocus />
          </label>
        )}
        <div className={'ask__actions' + (other ? ' ask__actions--three' : '')}>
          <button type="button" className="ask__cancel" onClick={() => finish(false)}>
            {cancel}
          </button>
          {other && (
            <button type="button" className="ask__cancel" onClick={() => finish('other')}>
              {other}
            </button>
          )}
          <button type="button" className={'ask__ok' + (danger ? ' ask__ok--danger' : '')} autoFocus={reason === undefined} disabled={short} onClick={() => finish(reason === undefined ? true : { reason: words.trim() })}>
            {confirm}
          </button>
        </div>
      </div>
    </dialog>
  )
}
