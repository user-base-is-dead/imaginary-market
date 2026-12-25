import { useEffect, useRef, useState, type ImgHTMLAttributes, type ReactNode } from 'react'
import { useReconnects } from '../lib/connection'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { ask } from './confirm'
import Icon from './Icon'
import './Photo.css'

/*
 * Every picture people upload is shown through this file. When one can't be loaded (deleted,
 * storage down, bad address) a note takes its place, so nobody sees a broken picture.
 */

/** The first address that still works. After the last one fails there is none, until the connection is back. */
function usePhoto(sources: string[]) {
  const reconnects = useReconnects()
  const key = sources.join(' ') + '#' + reconnects
  const [failed, setFailed] = useState({ key, n: 0 })
  const n = failed.key === key ? failed.n : 0
  const next = () => setFailed({ key, n: n + 1 })
  return {
    src: sources[n] as string | undefined,
    onError: next,
    // In the admin panel the page arrives ready-made: a picture may have failed before React was there to hear it.
    ref: (img: HTMLImageElement | null) => {
      if (img && img.complete && img.currentSrc && !img.naturalWidth) next()
    },
  }
}

/** What stands where a picture should be. Tiny places only have room for the icon. */
export function NoPhoto({ className = '' }: { className?: string }) {
  const { t } = useLocale()
  const text = t('No image', 'फ़ोटो नहीं है', '暂无图片')
  return (
    <span className={'nophoto ' + className} role="img" aria-label={text}>
      <span>
        <Icon name="image" size={24} />
        <b>{text}</b>
      </span>
    </span>
  )
}

/** A picture with its note. `sources` are tried in order. */
export default function Photo({ sources, className, ...img }: { sources: string[] } & Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'>) {
  const { src, onError, ref } = usePhoto(sources)
  if (!src) return <NoPhoto className={className} />
  return <img alt="" {...img} key={src} ref={ref} className={className} src={src} onError={onError} />
}

/** Fills a round or square avatar with the picture, or with the letters given as children. */
export function Face({ src, children }: { src?: string | null; children: ReactNode }) {
  const photo = usePhoto(src ? [src] : [])
  if (!photo.src) return <>{children}</>
  return <img key={photo.src} ref={photo.ref} className="face" src={photo.src} alt="" decoding="async" onError={photo.onError} />
}

const MAX = 10 * 1024 * 1024

/**
 * The button that adds, changes or removes one of your pictures. The first time it goes straight
 * to choosing a file; once there is a picture it asks what to do with it.
 */
export function PhotoButton({
  photo,
  wide,
  title,
  label,
  save,
  remove,
}: {
  photo: string | null | undefined
  /** a background instead of a profile picture */
  wide?: boolean
  title: string
  label: string
  save: (file: File) => Promise<unknown>
  remove: () => Promise<unknown>
}) {
  const { t } = useLocale()
  const { toast, refreshMe } = useStore()
  const file = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await work()
      await refreshMe()
      setOpen(false)
      toast({ title: done, tone: 'success' })
    } catch (e) {
      toast({ title: (e as Error).message, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const choose = (f?: File) => {
    if (!f) return
    if (f.size > MAX) return toast({ title: t('Images can be at most 10 MB', 'फ़ोटो अधिकतम 10 MB की हो सकती है', '图片不能超过 10 MB'), tone: 'error' })
    void run(() => save(f), t('Photo saved', 'फ़ोटो सेव हो गई', '照片已保存'))
  }
  const drop = async () => {
    if (await ask({ title: t('Remove this photo?', 'यह फ़ोटो हटाएँ?', '移除这张照片？'), confirm: t('Remove', 'हटाएँ', '移除'), cancel: t('Cancel', 'रद्द करें', '取消'), danger: true }))
      await run(remove, t('Photo removed', 'फ़ोटो हटा दी गई', '照片已移除'))
  }
  const uploading = t('Uploading…', 'अपलोड हो रहा है…', '正在上传…')
  return (
    <>
      <button
        type="button"
        className={wide ? 'photobtn' : 'photobtn photobtn--cam'}
        disabled={busy}
        aria-label={busy ? uploading : label}
        title={label}
        onClick={() => (photo ? setOpen(true) : file.current?.click())}
      >
        <Icon name={busy && !wide ? 'clock' : wide ? 'image' : 'camera'} size={wide ? 16 : 15} />
        {wide && (busy ? uploading : label)}
      </button>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={(e) => {
          choose(e.target.files?.[0])
          e.target.value = '' // the same file can be chosen again
        }}
      />
      {open && photo && (
        <PhotoDialog title={title} photo={photo} wide={wide} busy={busy} onClose={() => setOpen(false)}>
          <button type="button" className="ask__cancel photodlg__remove" disabled={busy} onClick={drop}>
            {t('Remove', 'हटाएँ', '移除')}
          </button>
          <button type="button" className="ask__ok" disabled={busy} onClick={() => file.current?.click()}>
            {busy ? uploading : t('Choose another', 'दूसरी चुनें', '换一张')}
          </button>
        </PhotoDialog>
      )}
    </>
  )
}

function PhotoDialog({ title, photo, wide, busy, onClose, children }: { title: string; photo: string; wide?: boolean; busy: boolean; onClose: () => void; children: ReactNode }) {
  const { t } = useLocale()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="ask"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose()
      }}
    >
      <div className="ask__box">
        <header className="photodlg__head">
          <h2>{title}</h2>
          <button type="button" aria-label={t('Close', 'बंद करें', '关闭')} disabled={busy} onClick={onClose}>
            <Icon name="x" size={18} />
          </button>
        </header>
        <div className={wide ? 'photodlg__photo is-wide' : 'photodlg__photo'}>
          <Photo sources={[photo]} />
        </div>
        <div className="ask__actions">{children}</div>
      </div>
    </dialog>
  )
}
