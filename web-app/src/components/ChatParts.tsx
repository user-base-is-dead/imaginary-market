import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { call } from '../api'
import type { ChatImage, ChatName, Tags } from '../api/types'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import { Face, NoPhoto } from './Photo'
import './ChatParts.css'

/*
 * What the shopper's and the admin's side of Support share. Usernames in a message open the profile
 * or store, photos last a day, and the writing box takes both.
 */

/** Where a username leads. */
const pageOf = (name: string, kind: Tags[string]) => (kind === 'store' ? '/store/' : '/u/') + name
/* The start is matched too, because older phones can't look behind a match. */
const TAG = /(^|[^\w@./-])@([a-z0-9_][a-z0-9_-]{2,29})/gi

/** The words of a message, with every real username as a link. `out`: opens in a new tab, for the admin panel. */
export function Words({ text, tags, out }: { text: string; tags?: Tags; out?: boolean }) {
  if (!tags) return <>{text}</>
  const parts: ReactNode[] = []
  let from = 0
  for (const m of text.matchAll(TAG)) {
    const full = m[2].toLowerCase()
    const name = tags[full] ? full : full.replace(/-+$/, '')
    if (!tags[name]) continue
    const at = m.index + m[1].length
    const label = text.slice(at, at + 1 + name.length)
    const to = pageOf(name, tags[name])
    parts.push(
      text.slice(from, at),
      out ? (
        <a key={at} className="tagged" href={to} target="_blank" rel="noreferrer">
          {label}
        </a>
      ) : (
        <Link key={at} className="tagged" to={to}>
          {label}
        </Link>
      ),
    )
    from = at + label.length
  }
  return (
    <>
      {parts}
      {text.slice(from)}
    </>
  )
}

/** Turns true at that moment, also on a page that stays open. */
function usePast(iso: string) {
  const [past, set] = useState(() => Date.parse(iso) <= Date.now())
  useEffect(() => {
    const left = Date.parse(iso) - Date.now()
    set(left <= 0)
    if (left <= 0) return
    const timer = window.setTimeout(() => set(true), left)
    return () => window.clearTimeout(timer)
  }, [iso])
  return past
}

/** The photo of a message. It keeps the same room before, while and after it loads, so the chat never jumps. */
export function ChatPhoto({ image, mine }: { image: ChatImage; mine: boolean }) {
  const { t, date } = useLocale()
  const past = usePast(image.until)
  const [open, setOpen] = useState(false)
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [image.url])
  if (past || !image.url)
    return (
      <span className="cpic-gone">
        <Icon name={past ? 'clock' : 'image'} size={16} />
        {!past
          ? t('Photo removed', 'फ़ोटो हटा दी गई', '照片已移除')
          : mine
            ? t('Your photo has expired', 'आपकी फ़ोटो की समय सीमा खत्म हो गई', '你的照片已过期')
            : t('This photo has expired', 'इस फ़ोटो की समय सीमा खत्म हो गई', '此照片已过期')}
      </span>
    )
  if (broken)
    return (
      <span className="cpic">
        <NoPhoto />
      </span>
    )
  return (
    <>
      <button type="button" className="cpic" aria-label={t('Open photo', 'फ़ोटो खोलें', '打开照片')} onClick={() => setOpen(true)}>
        <img src={image.url} alt="" decoding="async" onError={() => setBroken(true)} />
      </button>
      {open && (
        <BigPhoto
          src={image.url}
          note={t('Disappears', 'हट जाएगी:', '将于') + ' ' + date(image.until, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + t('', '', ' 移除')}
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}

export function BigPhoto({ src, note, close }: { src: string; note?: string; close: () => void }) {
  const { t } = useLocale()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  return (
    <dialog ref={ref} className="bigpic" aria-label={t('Photo', 'फ़ोटो', '照片')} onCancel={close} onKeyDown={(e) => e.stopPropagation()} onClick={close}>
      <img src={src} alt="" />
      <footer>
        {note && <span>{note}</span>}
        <button type="button" autoFocus onClick={close}>
          {t('Close', 'बंद करें', '关闭')}
        </button>
      </footer>
    </dialog>
  )
}

/* ------------------------------- Writing ------------------------------- */

/** On a phone's keyboard Enter starts a new line, and only the Send button sends. With a real keyboard Enter sends. */
export const enterSends = () => !window.matchMedia('(pointer: coarse)').matches

const TYPES = ['image/png', 'image/jpeg', 'image/webp']

/** The photo chosen for the next message. */
export function usePhotoDraft() {
  const { t } = useLocale()
  const [file, setFile] = useState<File | null>(null)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    if (!file) return setUrl('')
    const made = URL.createObjectURL(file)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [file])
  const pick = (f?: File | null) => {
    if (!f) return
    const wrong = !TYPES.includes(f.type)
      ? t('Use a PNG, JPG or WebP image', 'PNG, JPG या WebP फ़ोटो चुनें', '请使用 PNG、JPG 或 WebP 图片')
      : ''
    setError(wrong)
    if (!wrong) setFile(f)
  }
  const clear = useCallback(() => {
    setFile(null)
    setError('')
  }, [])
  return { file, url, error, pick, clear }
}
export type PhotoDraft = ReturnType<typeof usePhotoDraft>

/** What to send: plain JSON, or a form when there is a photo. */
export function messageData(fields: Record<string, unknown>, file: File | null) {
  if (!file) return fields
  const form = new FormData()
  form.append('data', JSON.stringify(fields))
  form.append('photo', file)
  return form
}

/** The chosen photo, above the box, with what will happen to it. */
export function DraftPhoto({ photo, sending }: { photo: PhotoDraft; sending: boolean }) {
  const { t } = useLocale()
  if (photo.error)
    return (
      <p className="cdraft__error" role="alert">
        {photo.error}
      </p>
    )
  if (!photo.url) return null
  return (
    <div className="cdraft">
      <img src={photo.url} alt="" />
      <span role="status">
        {sending ? t('Sending photo…', 'फ़ोटो भेजी जा रही है…', '正在发送照片…') : t('Photos are removed after 24 hours.', 'फ़ोटो 24 घंटे बाद हट जाती है।', '照片会在 24 小时后移除。')}
      </span>
      <button type="button" disabled={sending} aria-label={t('Take the photo out', 'फ़ोटो हटाएँ', '移除照片')} onClick={photo.clear}>
        <Icon name="x" size={16} />
      </button>
    </div>
  )
}

/** The "@..." being typed right before the caret. */
const typing = (text: string, caret: number) => /(?:^|[^\w@./-])@([a-z0-9_-]{0,30})$/i.exec(text.slice(0, caret))?.[1].toLowerCase()

/** The writing box: photo button, "@" button, and the list of usernames that opens after typing "@". */
export function ChatBox({
  value,
  onChange,
  onSend,
  photo,
  people = [],
  sending,
  max = 2000,
  label,
  placeholder,
}: {
  value: string
  onChange: (text: string) => void
  onSend: () => void
  photo: PhotoDraft
  /** who is in this chat: offered first */
  people?: ChatName[]
  sending: boolean
  max?: number
  label: string
  placeholder: string
}) {
  const { t } = useLocale()
  const box = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [word, setWord] = useState<string>()
  const [found, setFound] = useState<{ q: string; names: ChatName[] }>({ q: '', names: [] })
  const [at, setAt] = useState(0)
  const caret = useRef<number | null>(null)

  useEffect(() => {
    if (!word) return
    const ctrl = new AbortController()
    const timer = window.setTimeout(
      () => call<{ names: ChatName[] }>('GET', '/support/names?q=' + encodeURIComponent(word), undefined, ctrl.signal).then((r) => setFound({ q: word, names: r.names }), () => {}),
      140,
    )
    return () => {
      window.clearTimeout(timer)
      ctrl.abort()
    }
  }, [word])
  // After a name went in, the caret goes behind it. A sent message leaves an empty box and no list.
  useEffect(() => {
    if (!value) setWord(undefined)
    if (caret.current === null) return
    box.current?.focus()
    box.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [value])

  const here = word === undefined ? [] : people.filter((p) => p.name.startsWith(word))
  const all = word === undefined ? [] : [...here, ...(word ? found.names.filter((n) => n.name.startsWith(word) || (found.q === word && !here.some((h) => h.name === n.name))) : [])].filter((n, i, all) => all.findIndex((x) => x.name === n.name) === i).slice(0, 6)
  // a name that is written out needs no list any more
  const done = all.length === 1 && all[0].name === word
  const names = done ? [] : all
  const on = Math.min(at, names.length - 1)
  const look = (el: HTMLTextAreaElement) => {
    const next = el.selectionStart === el.selectionEnd ? typing(el.value, el.selectionStart) : undefined
    if (next !== word) setAt(0)
    setWord(next)
  }
  const put = (name: string) => {
    const end = box.current?.selectionStart ?? value.length
    const start = end - (word?.length ?? 0)
    const next = value.slice(0, start) + name + ' ' + value.slice(end).replace(/^ /, '')
    if (next.length > max) return
    caret.current = start + name.length + 1
    setWord(undefined)
    onChange(next)
  }
  const startName = () => {
    const el = box.current
    if (!el) return
    const i = el.selectionStart
    const gap = i && !/\s$/.test(value.slice(0, i)) ? ' ' : ''
    if (value.length + gap.length + 1 > max) return
    caret.current = i + gap.length + 1
    onChange(value.slice(0, i) + gap + '@' + value.slice(i))
    setWord('')
    setAt(0)
  }
  return (
    <>
      <button type="button" className="cbox__add" disabled={sending} aria-label={t('Add a photo', 'फ़ोटो जोड़ें', '添加照片')} title={t('Photo, for 24 hours', 'फ़ोटो, 24 घंटे के लिए', '照片，保留 24 小时')} onClick={() => file.current?.click()}>
        <Icon name="image" size={20} />
      </button>
      <input
        ref={file}
        type="file"
        accept={TYPES.join(',')}
        hidden
        onChange={(e) => {
          photo.pick(e.target.files?.[0])
          e.target.value = '' // the same file can be chosen again
          box.current?.focus()
        }}
      />
      <button type="button" className="cbox__add" disabled={sending} aria-label={t('Mention a username', 'यूज़रनेम जोड़ें', '提及用户名')} title={t('Mention someone or a store', 'किसी व्यक्ति या स्टोर का नाम जोड़ें', '提及某人或店铺')} onClick={startName}>
        <Icon name="at" size={20} />
      </button>
      <div className="cbox">
        <textarea
          ref={box}
          rows={1}
          maxLength={max}
          value={value}
          readOnly={sending}
          enterKeyHint="enter"
          aria-label={label}
          placeholder={placeholder}
          aria-expanded={word !== undefined}
          onChange={(e) => {
            onChange(e.target.value)
            look(e.target)
          }}
          onSelect={(e) => look(e.currentTarget)}
          onBlur={() => setWord(undefined)}
          onPaste={(e) => {
            const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'))
            if (!f) return
            e.preventDefault()
            photo.pick(f)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (word !== undefined && e.key === 'Escape') {
              e.stopPropagation()
              setWord(undefined)
            } else if (names.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault()
              setAt((on + (e.key === 'ArrowDown' ? 1 : names.length - 1)) % names.length)
            } else if (names.length && names[on].name !== word && ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab')) {
              e.preventDefault()
              put(names[on].name)
            } else if (e.key === 'Enter' && !e.shiftKey && enterSends()) {
              e.preventDefault()
              onSend()
            }
          }}
        />
        {word !== undefined && (names.length > 0 || !word) && !done && (
          <ul className="cnames" role="listbox" aria-label={t('Usernames', 'यूज़रनेम', '用户名')}>
            {names.map((n, i) => (
              <li key={n.name} role="option" aria-selected={i === on}>
                {/* pressing must not take the caret out of the box */}
                <button type="button" tabIndex={-1} className={i === on ? 'is-on' : ''} onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setAt(i)} onClick={() => put(n.name)}>
                  <span className={'cnames__face' + (n.kind === 'store' ? ' is-store' : '')}>
                    <Face src={n.photo}>{n.kind === 'store' ? <Icon name="store" size={15} /> : n.name.slice(0, 2).toUpperCase()}</Face>
                  </span>
                  <b>@{n.name}</b>
                  {n.kind === 'store' && <small>{n.title || t('Store', 'स्टोर', '店铺')}</small>}
                </button>
              </li>
            ))}
            {!names.length && <li className="cnames__hint">{t('Type a username of a person or store', 'व्यक्ति या स्टोर का यूज़रनेम लिखें', '输入用户或店铺的用户名')}</li>}
          </ul>
        )}
      </div>
    </>
  )
}
