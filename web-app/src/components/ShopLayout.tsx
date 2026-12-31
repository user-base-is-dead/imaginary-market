import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { getLayout } from '../api'
import { useFresh } from '../lib/connection'
import type { HomeLayout, Device, Crop, CardArea } from '../api/types'

declare global {
  interface Window {
    initialLayout?: HomeLayout
  }
}
const ShopContext = createContext<HomeLayout | null>(null)
export const useShopLayout = () => useContext(ShopContext)
const media: Record<Device, string> = {
  desktop: '(width > 1024px)',
  tablet: '(700px < width <= 1024px)',
  mobile: '(width <= 700px)',
}

function position(c: Crop) {
  return `object-position:${c.focusX}% ${c.focusY}%!important;transform-origin:${c.focusX}% ${c.focusY}%!important;transform:scale(${c.zoom / 100})!important;`
}

// Identical media queries run in the preview frame and on the storefront.
export function ShopStyles({ layout }: { layout: HomeLayout | null }) {
  if (!layout) return null
  const slides = layout.slides.filter((s) => s.visible)
  const css = (Object.keys(media) as Device[])
    .map((device) => {
      const prefs = layout.devices?.[device]
      let rules = ''
      if (prefs?.height) rules += `.home .carousel{height:${prefs.height}px;min-height:0}`
      slides.forEach((slide, i) => {
        const crop = slide.crops?.[device]
        if (crop) rules += `.home [data-slide="${i}"] .slide__fill{${position(crop)}}`
      })
      for (const [target, card] of Object.entries(prefs?.cards ?? {})) {
        if (!card || !/^[a-zA-Z]+$/.test(target)) continue
        const root = `[data-area="${target}"]`
        rules += `
        ${root} :is(.pgrid__inner,.mini-grid) {grid-template-columns:repeat(auto-fill,minmax(min(100%,${card.width}px),1fr));gap:${card.gap}px}
        ${root} .rail__track {grid-auto-columns:min(100%,${card.width}px);gap:${card.gap}px}
        ${root} :is(.pcard,.pcard__stage,.mini,.mini__stage) {border-radius:${card.radius}px}
        ${root} :is(.pcard__stage,.mini__stage) {aspect-ratio:auto;height:${card.height}px}
        ${root} :is(.pcard__stage,.mini__stage) .art--photo {object-fit:cover;${position(card)}}`
      }
      for (const [id, photo] of Object.entries(prefs?.photos ?? {})) {
        if (/^[\da-f-]+$/i.test(id)) rules += `[data-area] [data-item="${id}"] .art--photo{object-fit:cover;${position(photo)}}`
      }
      return rules ? '@media ' + media[device] + '{' + rules + '}' : ''
    })
    .join('')
  return css ? <style>{css}</style> : null
}

const pages: Record<string, CardArea> = {
  c: 'category',
  search: 'search',
  popular: 'popularPage',
  following: 'followingPage',
  deals: 'dealsPage',
  store: 'store',
  p: 'product',
  wishlist: 'wishlist',
}
export default function ShopLayout({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const [layout, set] = useState<HomeLayout | null>(() => window.initialLayout ?? null)
  const area = pages[pathname.split('/')[1]]
  const fresh = useFresh()
  /** Since when the layout on the page is known to be right: the page itself came with one. */
  const asked = useRef(fresh)
  const needed = pathname === '/' || !!area
  useEffect(() => {
    delete window.initialLayout
    if (!needed || (layout && asked.current === fresh)) return
    asked.current = fresh
    const abort = new AbortController()
    const request = getLayout(abort.signal).then((r) => r.layout)
    request
      .then((value) => {
        if (abort.signal.aborted) return
        set((old) => (JSON.stringify(old) === JSON.stringify(value) ? old : (value ?? null)))
      })
      .catch(() => {})
    return () => abort.abort()
  }, [needed, layout, fresh])
  return (
    <ShopContext.Provider value={layout}>
      <ShopStyles layout={layout} />
      <div style={{ display: 'contents' }} data-area={area}>
        {children}
      </div>
    </ShopContext.Provider>
  )
}
