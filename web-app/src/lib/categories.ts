import { useSyncExternalStore } from 'react'
import type { Category, CategoryId } from '../api/types'

/*
 * The shop's categories. Nothing is built in: admins create them, and the list
 * here is whatever /api/categories returns. It is loaded once before the shop
 * first renders (see main.tsx), so plain reads like `categories` and
 * `categoryById` are safe anywhere; components that must redraw when an admin
 * edits the list use `useCategories()`.
 */

/** The live list. Updated in place, so modules holding it always see the current one. */
export const categories: Category[] = []
export const categoryById = new Map<CategoryId, Category>()

let version = 0
const listeners = new Set<() => void>()

export function setCategories(next: Category[]) {
  if (loaded && JSON.stringify(next) === JSON.stringify(categories)) return
  categories.splice(0, categories.length, ...next)
  categoryById.clear()
  for (const c of next) categoryById.set(c.id, c)
  version++
  loaded = true
  listeners.forEach((fn) => fn())
}

let loaded = false
/** False until the server has answered once: an empty list then means "not known yet", not "none". */
export const categoriesLoaded = () => loaded

let loading: Promise<boolean> | null = null
/** Fetches the list from the API (once, unless `force`). Never throws: on failure the list stays as it was and the answer is false. */
export function loadCategories(force = false) {
  if (loading && !force) return loading
  loading = fetch('/api/categories', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((d: { categories: Category[] }) => {
      setCategories(d.categories)
      return true
    })
    .catch(() => {
      loading = null
      return false
    })
  return loading
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const snapshot = () => version

/** The current categories; the component redraws whenever the list changes. */
export function useCategories() {
  useSyncExternalStore(subscribe, snapshot, snapshot)
  return categories
}

const words = (id: string) => id.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())

/**
 * A category by id. A listing can point at a category that was removed (or
 * never created), so this always answers, with a plain stand-in for those.
 */
export function categoryOf(id: CategoryId): Category {
  return categoryById.get(id) ?? { id, name: words(id), short: words(id), blurb: '', icon: 'box', tint: '#64748b' }
}

/** Category names are typed by the admin in one language, so every language shows them as written. */
export function localizedCategory(id: CategoryId, _language?: 'en-US' | 'hi-IN' | 'zh-CN'): Category {
  return categoryOf(id)
}

/** The calm tint behind product images in this category. */
export const categoryTint = (id: CategoryId) => categoryOf(id).tint

/** Colours offered when an admin makes a category. */
export const TINTS = ['#14a27e', '#2f6bea', '#7a4cf0', '#0f9d76', '#e09a12', '#9333ea', '#1a8a52', '#0d9488', '#c2410c', '#db2777', '#64748b']
