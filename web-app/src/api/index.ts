/*
 * The one place the UI talks to the backend. Every call goes to /api on the
 * same origin (Vite proxies it to the API server in development), so the
 * session cookie travels with it.
 */
import { isDown, reportDown, reportUp, track } from '../lib/connection'
import { localizedMessage } from '../lib/messages'
import { shrink } from '../lib/shrink'
import type { ModGroup, Moderation, StoreBadge } from './types'
import type {
  AdminCategories,
  PaymentBook,
  AdminOrderChat,
  OrderChatMessage,
  UsdtPayment,
  AdminCategoryRequest,
  BuyMode,
  CategoryRequest,
  CategoryRequestInput,
  Fees,
  Bucket,
  Category,
  AdminOrder,
  AdminReview,
  AdminFeedback,
  FeedbackEntry,
  FeedbackSide,
  ItemFeedback,
  TradeSummary,
  Insights,
  Series,
  AdminOverview,
  SetupTask,
  AdminStore,
  AdminUser,
  User,
  CartLine,
  CategoryId,
  HomeData,
  LookupItem,
  Me,
  MyStore,
  Order,
  Product,
  ProductDetail,
  ProductInput,
  ProductPage,
  PhotoGroup,
  PhotoPage,
  PublicStore,
  HomeLayout,
  PublicUser,
  SearchScope,
  Suggestions,
  StoreHit,
  UserHit,
  SellerOrderItem,
  SortKey,
} from './types'

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(localizedMessage(message))
  }
}

/** Waits before asking again; an aborted request stops waiting. */
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      window.clearTimeout(id)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const id = window.setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })

/** Status 0 means the server never answered (as opposed to answering "no"). */
export async function call<T>(method: string, path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  // Reads are safe to repeat, so a restart of a second or two goes unnoticed. Writes are never sent twice.
  for (const ms of method === 'GET' ? [500, 1500] : []) {
    if (isDown()) break
    try {
      return await once<T>(method, path, data, signal)
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 0)) throw e
      await pause(ms, signal)
    }
  }
  try {
    const answer = await once<T>(method, path, data, signal)
    reportUp()
    return answer
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 0) reportDown()
      else reportUp()
    }
    throw e
  }
}

/** Tells a VPN from a real place, and picks the country when there is no address to go by. */
const ZONE = ((): Record<string, string> => {
  try {
    return { 'x-timezone': Intl.DateTimeFormat().resolvedOptions().timeZone }
  } catch {
    return {}
  }
})()
const UNREACHABLE = 'Can’t reach the server. Check your connection and try again.'
async function once<T>(method: string, path: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      signal,
      credentials: 'same-origin',
      headers: { ...ZONE, ...(!(data instanceof FormData) && data !== undefined && { 'content-type': 'application/json' }) },
      body: data instanceof FormData ? data : data === undefined ? undefined : JSON.stringify(data),
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(0, UNREACHABLE)
  }
  const json = await res.json().catch((e: Error) => {
    if (e.name === 'AbortError') throw e
    return null
  })
  // The API always answers in JSON. A bare 5xx comes from the proxy in front of it: the API is off or restarting.
  if (res.status >= 500 && json === null) throw new ApiError(0, UNREACHABLE)
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `Request failed (${res.status})`)
  return json as T
}

const get = <T>(path: string, signal?: AbortSignal) => track(call<T>('GET', path, undefined, signal))
const post = <T>(path: string, data?: unknown) => call<T>('POST', path, data ?? {})
const put = <T>(path: string, data?: unknown) => call<T>('PUT', path, data ?? {})


/* -------------------------------- Catalog -------------------------------- */

export interface ProductQuery {
  category?: CategoryId
  store?: string
  q?: string
  deals?: boolean
  /** only stores the signed-in shopper follows */
  following?: boolean
  brands?: string[]
  regions?: string[]
  delivery?: 'instant' | 'manual'
  minPrice?: number
  maxPrice?: number
  minRating?: number
  minOff?: number
  sort?: SortKey
  page?: number
}

export function listProducts(q: ProductQuery, signal?: AbortSignal) {
  const p = new URLSearchParams()
  const set = (k: string, v: string | number | undefined) => {
    if (v !== undefined && v !== '') p.set(k, String(v))
  }
  set('category', q.category)
  set('store', q.store)
  set('q', q.q)
  if (q.deals) p.set('deals', '1')
  if (q.following) p.set('following', '1')
  set('brand', q.brands?.join(','))
  set('region', q.regions?.join(','))
  set('delivery', q.delivery)
  set('min', q.minPrice)
  set('max', q.maxPrice)
  set('rating', q.minRating)
  set('off', q.minOff)
  set('sort', q.sort)
  set('page', q.page)
  return get<ProductPage>(`/products?${p}`, signal)
}

export const getProduct = (slug: string, signal?: AbortSignal) => get<ProductDetail>(`/products/${encodeURIComponent(slug)}`, signal)
export const suggest = (q: string, scope: SearchScope = 'all', signal?: AbortSignal) =>
  get<Suggestions>(`/search/suggest?q=${encodeURIComponent(q)}&scope=${scope}`, signal)
/** What the search box shows before anything is typed. */
export const getRecommended = (scope: SearchScope) => get<{ products: Product[]; stores: StoreHit[] }>(`/search/recommended?scope=${scope}`)
/* `near`: no name has it, these are only close to it. */
export const searchStores = (q: string, page = 1, signal?: AbortSignal) =>
  get<{ items: StoreHit[]; total: number; near: boolean }>(`/search/stores?q=${encodeURIComponent(q)}&page=${page}`, signal)
export const searchUsers = (q: string, page = 1, signal?: AbortSignal) =>
  get<{ items: UserHit[]; total: number; near: boolean }>(`/search/users?q=${encodeURIComponent(q)}&page=${page}`, signal)
export const getUser = (username: string, signal?: AbortSignal) => get<{ user: PublicUser }>(`/users/${encodeURIComponent(username)}`, signal)
/** What others said about a person, in one of their two roles; newest first, 20 a page. */
export const getFeedback = (username: string, side: FeedbackSide, page = 1, signal?: AbortSignal) =>
  get<{ feedback: FeedbackEntry[]; more: boolean }>(`/users/${encodeURIComponent(username)}/feedback?side=${side}&page=${page}`, signal)
export const followStore = (slug: string, follow: boolean) => post<{ following: boolean; followers: number }>(`/stores/${encodeURIComponent(slug)}/follow`, { follow })
export const getFollowing = (signal?: AbortSignal) => get<{ stores: { id: string; name: string; slug: string; logo: string | null; verified: boolean; badges: StoreBadge[]; owner: string; allowContact: boolean }[] }>('/following', signal)
export const getLayout = (signal?: AbortSignal) => get<{ layout: HomeLayout }>('/layout', signal)

export const getStore = (slug: string, signal?: AbortSignal) => get<PublicStore>(`/stores/${encodeURIComponent(slug)}`, signal)
export const getHome =(signal?: AbortSignal) => get<HomeData>('/home', signal)
export const lookupVariants = (ids: string[]) => post<{ items: LookupItem[] }>('/lookup/variants', { ids })
export const postReview = (slug: string, r: { rating: number; title: string; body: string }) => post<{ ok: true }>(`/products/${encodeURIComponent(slug)}/reviews`, r)

/* ------------------------------ Account ---------------------------------- */

export const auth = {
  me: () => get<Me>('/auth/me'),
  register: (r: { name: string; username: string; email: string; password: string }) => post<Me & { codeSent: boolean }>('/auth/register', r),
  login: (r: { email: string; password: string }) => post<Me>('/auth/login', r),
  sendCode: () => post<{ ok: true; resendIn?: number; alreadyVerified?: boolean }>('/auth/verify/send'),
  verify: (code: string) => post<Me>('/auth/verify', { code }),
  logout: () => post<{ ok: true }>('/auth/logout'),
  /** what a guest gave before; `locked`: they paid, so the refund wallet stays */
  guestDetails: () => get<{ guest: GuestDetails | null }>('/auth/guest'),
  /** buying without an account: makes the guest, or changes their contact */
  guest: (r: GuestContact) => post<Me>('/auth/guest', r),
  /** the private link from a guest's email */
  openGuest: (key: string) => post<{ ok: true }>('/auth/guest/open', { key }),
}

export interface GuestContact {
  email: string
  phone: string
  address: string
}
export type GuestDetails = GuestContact & { locked: boolean }

export interface SignInPlace {
  id: string
  browser: string
  system: string
  type: 'computer' | 'phone' | 'tablet'
  kind: 'shop' | 'admin'
  country: string
  region: string
  city: string
  ip: string
  network: string
  local: boolean
  vpn: '' | 'network' | 'clock'
  firstAt: string
  seenAt: string
}
export interface SignedInDevice {
  id: string
  kind: 'shop' | 'admin'
  current: boolean
  startedAt: string
  /** newest first */
  places: SignInPlace[]
}
export const securityApi = {
  list: () => get<{ sessions: SignedInDevice[]; earlier: SignInPlace[] }>('/security'),
  signOut: (which: { session: string } | { scope: 'others' | 'all' }) => post<{ ok: true }>('/security/sign-out', which),
  password: (current: string, next: string) => post<{ ok: true }>('/security/password', { current, next }),
}

/** One picture on its way to the server, made small first. */
const photoForm = async (file: File, kind: Parameters<typeof shrink>[1]) => {
  const form = new FormData()
  form.append('file', await shrink(file, kind))
  return form
}

export const profileApi = {
  savePhoto: async (kind: 'avatar' | 'cover', file: File) => put<{ url: string }>('/profile/photos/' + kind, await photoForm(file, kind)),
  removePhoto: (kind: 'avatar' | 'cover') => call<{ url: null }>('DELETE', '/profile/photos/' + kind),
  save: (r: { username: string; name: string }) => call<{ user: User }>('PATCH', '/profile', r),
  remove: (password: string) => call<{ ok: true }>('DELETE', '/profile', { password }),
  summary: () => get<{ summary: TradeSummary }>('/profile/summary'),
  wallet: () => get<{ address: string | null }>('/wallet'),
  saveWallet: (address: string, password: string) => put<{ address: string }>('/wallet', { address, password }),
}

export const cartApi = {
  get: () => get<{ lines: CartLine[] }>('/cart'),
  put: (lines: CartLine[]) => put<{ lines: CartLine[] }>('/cart', { lines }),
}

export const wishlistApi = {
  get: () => get<{ ids: string[]; products: Product[] }>('/wishlist'),
  add: (productId: string) => put<{ ok: true }>(`/wishlist/${productId}`),
  remove: (productId: string) => call<{ ok: true }>('DELETE', `/wishlist/${productId}`),
}

export const ordersApi = {
  config: () => get<{ paymentMode: 'usdt' | 'test' | 'off'; fees: Fees }>('/config'),
  list: () => get<{ orders: Order[] }>('/orders'),
  get: (code: string) => get<{ order: Order }>(`/orders/${encodeURIComponent(code)}`),
  /** `key` is the same for every try of one checkout, so it makes one order; `expect` is the total the buyer saw */
  place: (o: { lines: CartLine[]; currency: string; mode: BuyMode; checkNote: string; key?: string; expect: number }) => post<{ order: Order }>('/orders', o),
  confirm: (itemId: string) => post<{ order: Order }>(`/orders/items/${itemId}/confirm`),
  dispute: (itemId: string, reason: string) => post<{ order: Order }>(`/orders/items/${itemId}/dispute`, { reason }),
  /** the exact USDT amount and address for this order, and how far the payment is */
  usdt: (code: string) => post<{ payment: UsdtPayment | null }>(`/orders/${encodeURIComponent(code)}/usdt`),
  usdtClaim: (code: string, hash: string) => post<{ payment: UsdtPayment }>(`/orders/${encodeURIComponent(code)}/usdt/claim`, { hash }),
  payTest: (code: string) => post<{ order: Order }>(`/orders/${encodeURIComponent(code)}/pay-test`),
  cancel: (code: string) => post<{ order: Order }>(`/orders/${encodeURIComponent(code)}/cancel`),
  /** Rate the other side of a finished deal. The server knows whether I bought or sold it. Sending again replaces it. */
  /** The chat about a bought item, made on the first ask. The answer is its id in Chats. */
  chat: (itemId: string) => post<{ chat: string }>(`/orders/items/${itemId}/chat`),
  rate: (itemId: string, r: { positive: boolean; body: string }) => put<{ feedback: ItemFeedback }>(`/orders/items/${itemId}/feedback`, r),
}

/* ------------------------------- Selling --------------------------------- */

/** Bind requests to the store rendered in this tab, even after switching in another tab. */
export function sellerFor(storeId?: string) {
  const path = (url: string) => '/seller/' + url + (storeId ? '?store=' + encodeURIComponent(storeId) : '')
  return {
    /** sends a store application (or sends a turned-down one again) */
    createStore: (s: { name: string; handle: string; about: string; application: string; retryId?: string; country: string; region: string; city: string }) =>
      post<{ store: MyStore }>('/seller/store', s),
    updateStore: (s: { name: string; about: string; allowContact: boolean; place?: { country: string; region: string; city: string } }) =>
      call<{ store: MyStore }>('PATCH', path('store'), s),
    answer: (id: string, message: string, version: number) =>
      post<{ ok: true }>(`/seller/store/${id}/answer`, { message, version }),
    removeStore: (id: string, confirm: string) => call<{ ok: true }>('DELETE', `/seller/store/${id}`, { confirm }),
    categoryRequests: () => get<{ requests: CategoryRequest[] }>(path('category-requests')),
    requestCategory: (r: CategoryRequestInput) => post<{ requests: CategoryRequest[] }>(path('category-requests'), r),
    withdrawCategory: (id: string) => call<{ requests: CategoryRequest[] }>('DELETE', path(`category-requests/${id}`)),
    products: () => get<{ products: Product[] }>(path('products')),
    product: (id: string) => get<{ product: Product }>(path(`products/${id}`)),
    create: (p: ProductInput) => post<{ product: Product }>(path('products'), p),
    update: (id: string, p: ProductInput) => put<{ product: Product }>(path(`products/${id}`), p),
    setStatus: (id: string, status: 'draft' | 'active') => post<{ product: Product }>(path(`products/${id}/status`), { status }),
    remove: (id: string) => call<{ ok: true }>('DELETE', path(`products/${id}`)),
    upload: async (file: File) => post<{ url: string }>(path('uploads'), await photoForm(file, 'product')),
    savePhoto: async (kind: 'logo' | 'cover', file: File) => put<{ url: string }>(path('photos/' + kind), await photoForm(file, kind === 'logo' ? 'avatar' : 'cover')),
    removePhoto: (kind: 'logo' | 'cover') => call<{ url: null }>('DELETE', path('photos/' + kind)),
    orders: () => get<{ items: SellerOrderItem[] }>(path('orders')),
    deliver: (itemId: string, note: string) => post<{ ok: true }>(path(`orders/items/${itemId}/deliver`), { note }),
    /** the seller doesn't have `qty` of the `of` units: they go back to the buyer */
    refund: (itemId: string, r: { qty: number; of: number; reason: string }) => post<{ ok: true }>(path(`orders/items/${itemId}/refund`), r),
  }
}

export type RateSettings = { paused: boolean; message: string }
export type CategoryInput = Pick<Category, 'name' | 'short' | 'blurb' | 'icon' | 'tint'>

const modAt = (base: string) => {
  const person = (username: string) => `${base}/users/${encodeURIComponent(username)}`
  return {
    hide: (id: string, hidden: boolean) => post<{ ok: true }>(`${base}/products/${id}/hide`, { hidden }),
    badges: (id: string, b: { verified: boolean; badges: StoreBadge[] }) => post<{ verified: boolean; badges: StoreBadge[] }>(`${base}/stores/${id}/badges`, b),
    suspendStore: (id: string, suspended: boolean, reason = '') => post<{ ok: true }>(`${base}/stores/${id}/suspend`, { suspended, reason }),
    removeStorePhotos: (id: string) => call<{ ok: true }>('DELETE', `${base}/stores/${id}/photos`),
    removeUserPhotos: (username: string) => call<{ ok: true }>('DELETE', person(username) + '/photos'),
    user: (username: string) => get<Moderation>(person(username)),
    mute: (username: string, muted: boolean) => post<{ ok: true }>(person(username) + '/mute', { muted }),
    suspendUser: (username: string, suspended: boolean, reason = '') => post<{ ok: true }>(person(username) + '/suspend', { suspended, reason }),
    groups: () => get<{ groups: ModGroup[] }>(base + '/groups'),
    closeGroup: (id: string, closed: boolean) => post<{ ok: true }>(`${base}/groups/${id}/close`, { closed }),
  }
}
export type ModApi = ReturnType<typeof modAt>
export const modApi = { panel: modAt('/admin/mod') }

export const adminApi = {
  photos: (show: PhotoGroup, q: string, offset = 0, signal?: AbortSignal) => get<PhotoPage>(`/admin/photos?show=${show}&q=${encodeURIComponent(q)}&offset=${offset}`, signal),
  /** looks at what is really stored and brings the list up to date */
  checkPhotos: () => post<{ ok: true }>('/admin/photos/check'),
  removePhoto: (name: string) => call<{ gone: boolean }>('DELETE', '/admin/photos/' + name),
  /** up to 100 in one go */
  cleanPhotos: () => post<{ removed: number; failed: number; more: boolean }>('/admin/photos/clean'),
  me: () => get<{ admin: User | null }>('/admin/me'),
  feedback: (offset: number) => get<{ feedback: AdminFeedback[]; more: boolean }>(`/admin/feedback?offset=${offset}`),
  removeFeedback: (id: string) => call<{ ok: true }>('DELETE', `/admin/feedback/${id}`),
  login: (r: { email: string; password: string }) => post<{ admin: User }>('/admin/login', r),
  logout: () => post<{ ok: true }>('/admin/logout'),
  insights: () => get<Insights>('/admin/insights'),
  live: () => get<Record<string, number>>('/admin/live'),
  /** Opens the admin panel from a shop session that belongs to an admin. */
  createUser: (u: { name: string; username: string; email: string; password: string; role: 'buyer' | 'admin'; confirmed: boolean }) =>
    post<{ user: User }>('/admin/users', u),
  updateUser: (id: string, u: Partial<{ name: string; username: string; email: string; password: string; role: 'buyer' | 'admin'; confirmed: boolean }>) =>
    call<{ user: User }>('PATCH', `/admin/users/${id}`, u),
  categories: () => get<AdminCategories>('/admin/categories'),
  categoryRequests: () => get<{ smtp: boolean; requests: AdminCategoryRequest[] }>('/admin/category-requests'),
  approveCategory: (id: string, c: CategoryInput) => post<{ id: string }>(`/admin/category-requests/${id}/approve`, c),
  declineCategory: (id: string, note: string) => post<{ ok: true }>(`/admin/category-requests/${id}/decline`, { note }),
  chatAboutCategory: (id: string, message: string) => post<{ threadId: string }>(`/admin/category-requests/${id}/chat`, { message }),
  mailAboutCategory: (id: string, subject: string, text: string) => post<{ ok: true }>(`/admin/category-requests/${id}/mail`, { subject, text }),
  fees: () => get<Fees>('/admin/fees'),
  saveFees: (f: Fees) => put<Fees>('/admin/fees', f),
  payments: () => get<PaymentBook>('/admin/payments'),
  paySettings: (s: { on: boolean; address: string; password: string }) => put<PaymentBook['settings']>('/admin/payments/settings', s),
  /** `wallet` is where buyers pay when that isn't the site's own wallet */
  payWallet: () => get<{ wallet: { usdt: string; bnb: number } | null; site: { usdt: string; bnb: number; free: string } | null; bnbInr: number | null }>('/admin/payments/wallet'),
  makeSiteWallet: (password: string, receive: boolean) => post<{ address: string }>('/admin/payments/site-wallet', { password, receive }),
  siteWalletKey: (password: string) => post<{ key: string }>('/admin/payments/site-wallet/key', { password }),
  takeOut: (x: { amount: string; address: string; password: string }) => post<{ hash: string }>('/admin/payments/site-wallet/take', x),
  sendPayout: (id: string) => post<{ hash: string; amount: string }>(`/admin/payments/payouts/${id}/send`),
  orderChats: () => get<{ chats: AdminOrderChat[] }>('/admin/order-chats'),
  orderChat: (itemId: string, from: { after?: string; before?: string } = {}, signal?: AbortSignal) =>
    get<{ messages: OrderChatMessage[] }>(`/admin/order-chats/${itemId}?${new URLSearchParams(from)}`, signal),
  writeOrderChat: (itemId: string, text: string) => post<{ id: string }>(`/admin/order-chats/${itemId}`, { text }),
  payoutFee: (id: string) => get<{ bnb: number; possible: boolean; bnbInr: number; gas: string; net: string }>(`/admin/payments/payouts/${id}/fee`),
  startPayout: (id: string) => post<{ to: string; amount: string; data: string }>(`/admin/payments/payouts/${id}/start`),
  payoutSent: (id: string, hash: string) => post<{ ok: true }>(`/admin/payments/payouts/${id}/sent`, { hash }),
  undoPayout: (id: string, checked = false) => post<{ ok: true }>(`/admin/payments/payouts/${id}/undo`, { checked }),
  reviewPayment: (id: string, decision: 'accept' | 'refund' | 'dismiss') => post<{ state: UsdtPayment['state'] }>(`/admin/payments/review/${id}`, { decision }),
  /** with an order's code it goes back to that buyer; null means it was no buyer's money */
  decideStray: (id: string, code: string | null) => post<{ ok: true }>(`/admin/payments/strays/${id}`, { code }),
  missedSeen: () => post<{ ok: true }>('/admin/payments/missed/seen'),
  refundItem: (id: string, r: { qty: number; of: number; reason: string }) => post<{ ok: true }>(`/admin/orders/items/${id}/refund`, r),
  settleEscrow: (id: string, decision: 'release' | 'refund', note: string) => post<{ ok: true }>(`/admin/escrow/${id}/settle`, { decision, note }),
  createCategory: (c: CategoryInput & { id?: string }) => post<AdminCategories>('/admin/categories', c),
  updateCategory: (id: string, c: CategoryInput) => call<AdminCategories>('PATCH', `/admin/categories/${encodeURIComponent(id)}`, c),
  deleteCategory: (id: string) => call<AdminCategories>('DELETE', `/admin/categories/${encodeURIComponent(id)}`),
  orderCategories: (ids: string[]) => put<AdminCategories>('/admin/categories/order', { ids }),
  series: (from: Date, to: Date, bucket: Bucket) =>
    get<Series>(`/admin/series?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), bucket })}`),
  reviews: (offset = 0) => get<{ reviews: AdminReview[]; more: boolean }>(`/admin/reviews?offset=${offset}`),
  users: (offset = 0) => get<{ users: AdminUser[]; more: boolean }>(`/admin/users?offset=${offset}`),
  rates: () => get<RateSettings>('/admin/exchange-rates'),
  saveRates: (settings: RateSettings) => post<RateSettings>('/admin/exchange-rates', settings),
  overview: () => get<AdminOverview>('/admin/overview'),
  stores: () => get<{ stores: AdminStore[] }>('/admin/stores'),
  reviewStore: (id: string, decision: 'approve' | 'reject', note: string, version:number) => post<{ ok: true }>(`/admin/stores/${id}/review`, { decision, note, version }),
  /** writes in the store's chat; `keep` answers an appeal, and the store stays suspended */
  askStore: (id: string, message: string, version: number, keep = false) => post<{ ok: true }>(`/admin/stores/${id}/question`, { message, version, keep }),
  storeAnswered: (id: string) => post<{ ok: true }>(`/admin/stores/${id}/answered`),
  setup: () => get<{ steps: SetupTask[] }>('/admin/setup'),
  layout: () => get<{ layout: HomeLayout; defaults: HomeLayout }>('/admin/layout'),
  saveLayout: (l: HomeLayout) => put<{ layout: HomeLayout }>('/admin/layout', l),
  upload: async (file: File) => post<{ url: string }>('/admin/uploads', await photoForm(file, 'banner')),
  products: (offset = 0, category = '', store = '') =>
    get<{ products: Product[]; more: boolean }>(`/admin/products?${new URLSearchParams({ offset: String(offset), category, store })}`),
  hide: (id: string, hidden: boolean) => post<{ ok: true }>(`/admin/mod/products/${id}/hide`, { hidden }),
  orders: (offset = 0) => get<{ orders: AdminOrder[]; more: boolean }>(`/admin/orders?offset=${offset}`),
}

/* -------------------------------- Helpers -------------------------------- */

export { categories, categoryById, categoryOf } from '../lib/categories'
