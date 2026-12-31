import { getStore } from '../api'
import type { PublicStore } from '../api/types'
import DeliveryTime from '../components/DeliveryTime'
import Grow from '../components/Grow'
import { deliveryText } from '../components/ProductCard'
import { PriceEntry, StockBoxes } from '../components/ListingTools'
import { supportMoved } from '../components/SupportChat'
import Loading from '../components/Loading'
import OrderChat from '../components/OrderChat'
import { StoreChatId, StoreLog, StoreWrite } from '../components/StoreChat'
import { readStoreChat, suspension, unreadStoreChat } from '../lib/storeChat'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, NavLink, useNavigate, useParams, useSearchParams } from 'react-router'
import { sellerFor } from '../api'
import Photo, { Face, PhotoButton } from '../components/Photo'
import Select from '../components/Select'
import type { MyStore } from '../api/types'
import { useCategories } from '../lib/categories'
import { useReconnects } from '../lib/connection'
import { usePoll } from '../lib/usePoll'
import CategoryIcon from '../components/art/CategoryIcon'
import type { CategoryId, Delivery, Product, ProductInput, SellerOrderItem } from '../api/types'
import { useLocale } from '../state/locale'
import { useTitle } from '../lib/useTitle'
import PlaceFields, { countryName } from '../components/PlaceFields'
import { BadgeList } from '../components/StoreBadges'
import Icon from '../components/Icon'
import ProductImage, { smallFirst, stageTint } from '../components/ProductImage'
import { useStore } from '../state/store'
import DeleteDialog from '../components/DeleteDialog'
import Fold from '../components/Fold'
import EscrowNote from '../components/EscrowNote'
import WalletForm, { PayoutNote } from '../components/WalletForm'
import { useMyWallet } from '../lib/payoutWallet'
import { useOrderStatus } from './Account'
import StatusTabs, { useStatusTab } from '../components/StatusTabs'
import { RateDeal } from '../components/Feedback'
import { sellerBucket, type SellerBucket } from '../lib/buckets'
import Dashed from '../components/art/Dashed'
import './Sell.css'
import { ask } from '../components/confirm'
import { guardLeave } from '../components/Back'

const time: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

export function useSeller() {
  const { me } = useStore()
  const [params] = useSearchParams()
  const requested = params.get('store')
  const stores = me?.stores ?? (me?.store ? [me.store] : [])
  const store = requested ? stores.find((s) => s.id === requested) : me?.store
  const link = (url: string) =>
    !store || !url.startsWith('/sell') ? url : url + (url.includes('?') ? '&' : '?') + 'store=' + store.id
  return { stores, store, requested, link, sellerApi: sellerFor(store?.id) }
}

/** Where a product stands for its seller. One that waits for an admin is no longer a draft, though it isn't on sale yet. */
type Shelf = 'active' | 'review' | 'draft' | 'hidden'
const shelfOf = (p: Product): Shelf => (p.status === 'draft' && p.reviewState === 'pending' ? 'review' : p.status)

/** Asks first, then deletes a product or takes its submission back. Both say whether it was done. */
function useDraftActions() {
  const { t } = useLocale()
  const { toast } = useStore()
  const { sellerApi } = useSeller()
  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work()
      supportMoved()
      toast({ title: done, tone: 'success' })
      return true
    } catch (e) {
      toast({ title: (e as Error).message, tone: 'error' })
      return false
    }
  }
  return {
    remove: async (p: Product) =>
      (await ask({
        title: t(`Delete “${p.title}”?`, `“${p.title}” को मिटाएँ?`, `删除“${p.title}”？`),
        body:
          p.reviewState === 'approved'
            ? t('This can’t be undone. A replacement needs a new review. Pause the listing to keep its approval.', 'इसे वापस नहीं लाया जा सकेगा। नए प्रोडक्ट की फिर से जाँच होगी। मंज़ूरी बनाए रखने के लिए इसे बस रोक दें।', '此操作无法撤销。新商品需要重新审核；如想保留审核结果，请改为暂停。')
            : t('This can’t be undone. Deliveries saved in it are deleted too.', 'इसे वापस नहीं लाया जा सकेगा। इसमें सेव की गई डिलीवरी भी मिट जाएँगी।', '此操作无法撤销，其中保存的交付内容也会被删除。'),
        confirm: t('Delete', 'मिटाएँ', '删除'),
        cancel: t('Cancel', 'रद्द करें', '取消'),
        danger: true,
      })) &&
      run(
        () => sellerApi.remove(p.id),
        shelfOf(p) === 'draft' && p.reviewState !== 'approved' ? t('Draft deleted', 'ड्राफ़्ट मिटाया गया', '草稿已删除') : t('Product deleted', 'प्रोडक्ट मिटाया गया', '商品已删除'),
      ),
    withdraw: async (p: Product) =>
      (await ask({
        title: t('Cancel the review?', 'जाँच रद्द करें?', '取消审核？'),
        body: t('It goes back to your drafts. You can submit it again any time.', 'यह वापस आपके ड्राफ़्ट में चला जाएगा। आप इसे कभी भी दोबारा भेज सकते हैं।', '商品会回到草稿，你可以随时重新提交。'),
        confirm: t('Cancel review', 'जाँच रद्द करें', '取消审核'),
        cancel: t('Keep it in review', 'जाँच में रहने दें', '继续审核'),
      })) && run(() => sellerApi.setStatus(p.id, 'draft'), t('Moved back to drafts', 'वापस ड्राफ़्ट में गया', '已移回草稿')),
  }
}

/** Changing store or using Back must clear the previous store's forms and order list. */
export function scoped(Panel: () => ReactNode) {
  return function SellerPage() {
    const { store, requested } = useSeller()
    if (requested && requested !== 'new' && !store) return <Navigate replace to="/sell" />
    return <Panel key={store?.id ?? requested ?? 'first'} />
  }
}

function SwitchStore() {
  const { store, stores } = useSeller()
  const { t } = useLocale()
  const navigate = useNavigate()
  const waiting = stores.filter((s) => s.status === 'pending' && s.applicationMessages.at(-1)?.by === 'admin')
  const other = waiting.find((s) => s.id !== store?.id)
  if (stores.length < 2) return null
  return (
    <div className="store-switch">
      <Select
        sheet
        value={store?.id ?? 'new'}
        label={t('Choose a store', 'स्टोर चुनें', '选择店铺')}
        options={[
          ...stores.map((s) => ({
            value: s.id,
            short: '@' + s.slug,
            label:
              '@' +
              s.slug +
              (s.status === 'approved'
                ? ''
                : s.status === 'suspended'
                  ? t(' · Suspended', ' · रोका गया', ' · 已停用')
                  : s.status === 'rejected'
                  ? t(' · Declined', ' · अस्वीकृत', ' · 未通过')
                  : s.applicationMessages.at(-1)?.by === 'admin'
                    ? t(' · Reply needed', ' · जवाब दें', ' · 等待回复')
                    : t(' · Pending', ' · समीक्षा जारी', ' · 审核中')),
          })),
          // only while filling in the form for one more store
          ...(store ? [] : [{ value: 'new', label: t('New store', 'नया स्टोर', '新店铺') }]),
        ]}
        onChange={(id) => navigate('/sell?store=' + id, { replace: true })}
      />
      {other && (
        <Link className="store-switch__alert" to={'/sell?store=' + other.id}>
          {t('Reply requested', 'जवाब चाहिए', '请回复')} · @{other.slug}
        </Link>
      )}
    </div>
  )
}

/** The store's chat with the admins. It keeps everything from the application on; `write` is what can be said now. */
function StoreChat({ store, write }: { store: MyStore; write: ReactNode }) {
  const { refreshMe } = useStore()
  const { t } = useLocale()
  const seen = store.applicationMessages.length
  useEffect(() => {
    // Read once it is on screen: that takes the mark off the header and the menu.
    const look = () => {
      if (!document.hidden && readStoreChat(store)) void refreshMe()
    }
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.id, seen])
  return (
    <section className="panel stc" aria-label={t('Store chat', 'स्टोर चैट', '店铺会话')}>
      <header>
        <h2>{t('Store chat', 'स्टोर चैट', '店铺会话')}</h2>
        <StoreChatId storeId={store.id} />
      </header>
      <StoreLog application={store.application} entries={store.applicationMessages} side="seller" />
      {write}
    </section>
  )
}

/** Sends one message, then shows it. A page that is behind gets the newer messages instead. */
function useStoreWrite(store: MyStore) {
  const { refreshMe } = useStore()
  const { sellerApi } = useSeller()
  return async (text: string) => {
    try {
      await sellerApi.answer(store.id, text, store.applicationMessages.length)
    } finally {
      await refreshMe()
    }
  }
}

function ApplicationReview({ store }: { store: MyStore }) {
  const { t } = useLocale()
  const send = useStoreWrite(store)
  const asked = store.applicationMessages.at(-1)?.by === 'admin'
  return (
    <StoreChat
      store={store}
      write={
        asked ? (
          <StoreWrite send={send} label={t('Your reply', 'आपका जवाब', '回复')} placeholder={t('Write your reply…', 'अपना जवाब लिखें…', '输入回复…')} />
        ) : (
          <p className="stc__note">{t('We are checking this. If we need to know more, we ask you here.', 'हम जाँच कर रहे हैं। कुछ और जानना होगा तो यहीं पूछेंगे।', '我们正在审核。如需了解更多，会在这里问你。')}</p>
        )
      }
    />
  )
}

/** A suspended store: why, and a button to appeal. The appeal and its answer stay in the store's chat. */
function Suspended({ store }: { store: MyStore }) {
  const { t } = useLocale()
  const { link } = useSeller()
  const { toast } = useStore()
  const send = useStoreWrite(store)
  const [writing, setWriting] = useState(false)
  const state = suspension(store)
  const appealed = state === 'appealed'
  return (
    <main id="main" className="container page sapply">
      <header className="page__head">
        <div>
          <h1>{t('Your store is suspended', 'आपका स्टोर रोक दिया गया है', '你的店铺已被停用')}</h1>
          <p>{t('Buyers can’t see it or its products right now.', 'खरीदार अभी इसे या इसके प्रोडक्ट नहीं देख सकते।', '买家目前看不到店铺及其商品。')}</p>
        </div>
      </header>
      <SwitchStore />
      <section className="panel sform sapply__rejected" role="alert">
        <b>{t('Why', 'वजह', '原因')}</b>
        <p>{store.reviewNote}</p>
        <small>
          {appealed
            ? t('Your appeal was sent. We look at it and answer in the chat below.', 'आपकी अपील भेज दी गई है। हम देखकर नीचे चैट में जवाब देंगे।', '申诉已提交，我们查看后会在下方会话中答复。')
            : state === 'kept'
              ? t('We looked at your appeal and the store stays suspended. Our answer is in the chat below.', 'हमने आपकी अपील देखी, पर स्टोर अभी रुका रहेगा। जवाब नीचे चैट में है।', '我们已查看你的申诉，店铺维持停用。答复见下方会话。')
              : t('Do you think this is a mistake? Appeal, and we look at it again.', 'क्या यह गलती से हुआ है? अपील करें, हम दोबारा देखेंगे।', '认为有误？提交申诉，我们会重新查看。')}
        </small>
        <div className="sapply__do">
          {!appealed && !writing && (
            <button type="button" className="btn btn--primary" onClick={() => setWriting(true)}>
              {state === 'kept' ? t('Appeal again', 'फिर से अपील करें', '再次申诉') : t('Appeal', 'अपील करें', '提交申诉')}
            </button>
          )}
          <Link to={link('/sell/orders')} className="btn btn--ghost">
            {t('Open my orders', 'मेरे ऑर्डर खोलें', '查看订单')}
          </Link>
        </div>
        <small>{t('Orders that are already paid still need to be delivered.', 'जिन ऑर्डर का भुगतान हो चुका है, उन्हें डिलीवर करना बाकी है।', '已付款的订单仍需发货。')}</small>
      </section>
      <StoreChat
        store={store}
        write={
          appealed ? (
            <StoreWrite key="more" send={send} label={t('Message', 'संदेश', '消息')} placeholder={t('Add something to your appeal…', 'अपनी अपील में कुछ और जोड़ें…', '为申诉补充说明…')} />
          ) : writing ? (
            <StoreWrite
              key="appeal"
              autoFocus
              action={t('Send appeal', 'अपील भेजें', '提交申诉')}
              label={t('Your appeal', 'आपकी अपील', '你的申诉')}
              placeholder={t('Why should your store open again?', 'आपका स्टोर फिर से क्यों खुलना चाहिए?', '为什么应该重新开放你的店铺？')}
              send={async (text) => {
                await send(text)
                setWriting(false)
                toast({ title: t('Appeal sent', 'अपील भेज दी गई', '申诉已提交'), tone: 'success' })
              }}
            />
          ) : (
            <p className="stc__note">{t('Press Appeal to write to us.', 'हमें लिखने के लिए अपील करें दबाएँ।', '点击“提交申诉”即可联系我们。')}</p>
          )
        }
      />
    </main>
  )
}

/** An open store's chat with the admins, on its own page in the Seller Center. */
export const SellChat = scoped(SellChatPanel)
function SellChatPanel() {
  const { store, link } = useSeller()
  if (!store || store.status !== 'approved') return <Navigate to={link('/sell')} replace />
  return <OpenStoreChat store={store} />
}
function OpenStoreChat({ store }: { store: MyStore }) {
  const { t } = useLocale()
  const send = useStoreWrite(store)
  return (
    <SellShell title={t('Store chat', 'स्टोर चैट', '店铺会话')} sub={t('Your store and imaginary. Buyers don’t see this.', 'आपका स्टोर और imaginary। खरीदार इसे नहीं देखते।', '你的店铺与 imaginary 的会话，买家看不到。')}>
      <StoreChat store={store} write={<StoreWrite send={send} label={t('Message', 'संदेश', '消息')} placeholder={t('Write a message…', 'संदेश लिखें…', '输入消息…')} />} />
    </SellShell>
  )
}

/** What each store's menu showed last. Every page of the Seller Center draws the menu anew, and it must not start empty. */
const lastFacts = new Map<string, PublicStore>()

/**
 * The Seller Center: a sidebar for the store's own pages, and the page on the right.
 * Your personal account lives apart, on /profile; this is only about the store.
 */
function StoreFacts({slug}:{slug:string}){
  const {date}=useLocale()
  const [details,setDetails]=useState(() => lastFacts.get(slug))
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    const ctrl=new AbortController()
    getStore(slug,ctrl.signal).then((d)=>{
      lastFacts.set(slug,d)
      setDetails(d)
    }).catch(()=>{ if(!ctrl.signal.aborted)setFailed(true) })
    return ()=>ctrl.abort()
  },[slug])
  // The first time, the lines keep their room, so the menu under them doesn't jump.
  if(!details)return failed ? null : <div className="store-summary-facts" aria-hidden="true"><span>&nbsp;</span><span>&nbsp;</span><span>&nbsp;</span></div>
  const {store,stats}=details
  return <div className="store-summary-facts">
    {store.owner && <Link to={'/u/'+store.owner}>Owner @{store.owner}</Link>}
    <span>Selling since {date(store.createdAt,{month:'short',year:'numeric'})}</span>
    <span>{stats.followers} followers · {stats.sold} sold · {stats.delivered} delivered</span>
  </div>
}

export function SellShell({ title, sub, action, children }: { title: string; sub?: ReactNode; action?: ReactNode; children: ReactNode }) {
  const { t,language } = useLocale()
  const { store, link } = useSeller()
  useTitle(title)
  return (
    <main id="main" className="container page scenter">
      <aside className="scenter__side" aria-label={t('Seller Center', 'सेलर सेंटर', '卖家中心')}>
        {store && (
          <div className="scenter__store">
            <span className="scenter__avatar" aria-hidden="true">
              <Face src={store.logo}>{initialsOf(store.name)}</Face>
            </span>
            <span>
              <b>
                {store.name}
                <BadgeList store={store} size={18} />
              </b>
              <small>@{store.slug} · {countryName(store.country,language)}</small>
              <Link to={`/store/${store.slug}`} className="slink">
                {t('View my store', 'मेरा स्टोर देखें', '查看我的店铺')}
              </Link>
            </span>
            <div className="seller-summary"><StoreFacts key={store.slug} slug={store.slug}/>{store.about && <p>{store.about}</p>}</div>
          </div>
        )}
        <SwitchStore />
        <Link className="btn btn--primary" to={link('/sell/products/new')}><Icon name="plus" size={17}/>{t('Sell','बेचें','出售')}</Link>
        <nav className="scenter__nav">
          <NavLink to={link('/sell')} end replace>
            <Icon name="home" size={18} /> {t('Home', 'होम', '首页')}
          </NavLink>
          <NavLink to={link('/sell/products')} replace>
            <Icon name="tag" size={18} /> {t('My products', 'मेरे प्रोडक्ट', '我的商品')}
          </NavLink>
          <NavLink to={link('/sell/categories')} replace>
            <Icon name="grid" size={18} /> {t('Categories', 'श्रेणियाँ', '分类')}
          </NavLink>
          <NavLink to={link('/sell/orders')} replace>
            <Icon name="bag" size={18} /> {t('Orders', 'ऑर्डर', '订单')}
          </NavLink>
          <NavLink to={link('/sell/profile')} replace>
            <Icon name="store" size={18} /> {t('Store', 'स्टोर', '店铺')}
          </NavLink>
          <NavLink to={link('/sell/chat')} replace>
            <Icon name="chat" size={18} /> {t('Chat', 'चैट', '会话')}
            {store && unreadStoreChat(store) && <i className="scenter__new" role="img" aria-label={t('New message', 'नया संदेश', '新消息')} />}
          </NavLink>
        </nav>
      </aside>
      <div className="scenter__main">
        <header className="page__head">
          <div>
            <h1>{title}</h1>
            {sub ? <p>{sub}</p> : null}
          </div>
          {action}
        </header>
        {children}
      </div>
    </main>
  )
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?'

/** Seller pages need a store; without one they send you to set it up. */
export function NeedStore({ children, evenSuspended }: { children: ReactNode; evenSuspended?: boolean }) {
  const { store } = useSeller()
  if (evenSuspended && store?.status === 'suspended') return <>{children}</>
  // Selling opens once an admin approves the store application.
  if (store?.status !== 'approved') return <Navigate to="/sell" replace />
  return <>{children}</>
}

/* --------------------------------- Store -------------------------------- */

function StoreForm({
  initial,
  onSaved,
  onCancel,
  submitLabel,
}: {
  initial?: MyStore
  onSaved: () => void
  onCancel?: () => void
  submitLabel: string
}) {
  const { t } = useLocale()
  const { sellerApi } = useSeller()
  const [allowContact, setContact] = useState(initial?.allowContact ?? false)
  const [name, setName] = useState(initial?.name ?? '')
  const [about, setAbout] = useState(initial?.about ?? '')
  const [place, setPlace] = useState({ country: '', region: '', city: '' })
  // Stores from before this was asked: they can add it once.
  const askPlace = Boolean(initial) && !initial!.country
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { toast, me } = useStore()

  if (!initial && me?.user && !me.user.emailVerified)
    return (
      <section className="panel sform">
        <p>{t('Verify your email address before opening a store.', 'स्टोर खोलने से पहले अपना ईमेल सत्यापित करें।', '开店前请先验证你的邮箱。')}</p>
        <Link to="/verify?next=/sell" className="btn btn--primary">
          {t('Verify email', 'ईमेल सत्यापित करें', '验证邮箱')}
        </Link>
      </section>
    )

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const filled = askPlace && place.country && place.region.trim() && place.city.trim()
      await sellerApi.updateStore({ name, about, allowContact, ...(filled && { place }) })
      toast({ title: t('Store updated', 'स्टोर की जानकारी अपडेट हो गई', '店铺信息已更新'), tone: 'success' })
      onSaved()
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="panel sform store-form" onSubmit={submit}>
      <label className="field">
        <span>{t('Store name', 'स्टोर का नाम', '店铺名称')}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} autoFocus={!!onCancel} />
        <small>{t('Buyers see this on every product.', 'खरीदारों को यह नाम हर प्रोडक्ट पर दिखेगा।', '买家可以在每件商品上看到这个名称。')}</small>
      </label>
      <label className="field">
        <span>{t('About your store (optional)', 'स्टोर के बारे में (वैकल्पिक)', '店铺简介（选填）')}</span>
        <textarea value={about} onChange={(e) => setAbout(e.target.value)} rows={3} maxLength={500} />
      </label>
      {askPlace && <PlaceFields value={place} onChange={setPlace} />}
      <label className="scheck">
        <input type="checkbox" checked={allowContact} onChange={e=>setContact(e.target.checked)} />
        {t('Allow buyers to contact me privately from this store','इस स्टोर से खरीदारों को निजी संदेश भेजने दें','允许买家从此店铺私信我')}
      </label>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="sform__actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? t('Saving…', 'सेव हो रहा है…', '正在保存…') : submitLabel}
        </button>
        {onCancel ? (
          <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={busy}>
            {t('Cancel', 'रद्द करें', '取消')}
          </button>
        ) : null}
      </div>
    </form>
  )
}

/** The store application: its name, its link, and what will be sold there. */
function ApplyForm({ initial, onSaved }: { initial?: MyStore; onSaved: () => Promise<void> }) {
  const { sellerApi } = useSeller()
  const navigate = useNavigate()
  const { t } = useLocale()
  const { toast, me } = useStore()
  const [name, setName] = useState(initial?.name ?? '')
  const [handle, setHandle] = useState(initial?.slug ?? '')
  const [handleTouched, setHandleTouched] = useState(Boolean(initial))
  const [application, setApplication] = useState(initial?.application ?? '')
  const [place, setPlace] = useState({ country: initial?.country ?? '', region: initial?.region ?? '', city: initial?.city ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const autoHandle = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30)
  const shownHandle = handleTouched ? handle : autoHandle
  const missing = 20 - application.trim().length

  if (me?.user && !me.user.emailVerified)
    return (
      <section className="panel sform">
        <p>{t('First, verify your email.', 'पहले अपना ईमेल सत्यापित करें।', '请先验证你的邮箱。')}</p>
        <Link to="/verify?next=/sell" className="btn btn--primary">
          {t('Verify email', 'ईमेल सत्यापित करें', '验证邮箱')}
        </Link>
      </section>
    )

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!place.country) return setError(t('Choose your country', 'अपना देश चुनें', '请选择国家/地区'))
    setBusy(true)
    setError('')
    try {
      // "About" is edited later on the Store page; re-applying keeps what was there
      const { store } = await sellerApi.createStore({ name, handle: shownHandle, about: initial?.about ?? '', application, ...place, retryId: initial?.id })
      toast({ title: t('Sent', 'भेज दिया गया', '已提交'), body: t('We will tell you here once we have checked it.', 'जाँच होते ही आपको यहीं बता देंगे।', '审核后会在这里通知你。'), tone: 'success' })
      await onSaved()
      navigate('/sell?store=' + store.id, { replace: true })
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="panel sform store-form" onSubmit={submit}>
      <div className="sgrid sapply__names">
        <label className="field">
          <span>{t('Store name', 'स्टोर का नाम', '店铺名称')}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={60} placeholder="PowerX Games" />
          <small>{t('Buyers see this name.', 'खरीदार यही नाम देखेंगे।', '买家会看到这个名称。')}</small>
        </label>
        <label className="field">
          <span>{t('Store link', 'स्टोर लिंक', '店铺链接')}</span>
          <div className="sprefix">
            <span>/store/</span>
            <input
              value={shownHandle}
              onChange={(e) => {
                setHandleTouched(true)
                setHandle(e.target.value.toLowerCase())
              }}
              required
              pattern="[a-z0-9][a-z0-9_\-]{2,29}"
              title={t('3 to 30 letters, numbers, - or _', '3 से 30 अक्षर, अंक, - या _', '3 到 30 个字母、数字、- 或 _')}
              maxLength={30}
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <small>{t('English letters, numbers, - or _', 'अंग्रेज़ी अक्षर, अंक, - या _', '英文字母、数字、- 或 _')}</small>
        </label>
      </div>
      <PlaceFields value={place} onChange={setPlace} />
      <label className="field">
        <span>{t('Store description', 'स्टोर का विवरण', '店铺简介')}</span>
        <textarea
          value={application}
          onChange={(e) => setApplication(e.target.value)}
          rows={3}
          required
          minLength={20}
          maxLength={2000}
          placeholder={t(
            'Introduce your store in a few sentences. Describe who you serve and what makes your store different.',
            'कुछ वाक्यों में अपने स्टोर का परिचय दें। बताएँ कि आपके ग्राहक कौन हैं और आपके स्टोर की क्या खासियत है।',
            '用几句话介绍你的店铺，说明你的主要客户群体和店铺特色。',
          )}
        />
        {missing > 0 && <small>{t(`${missing} more characters needed`, `${missing} अक्षर और लिखें`, `还需 ${missing} 个字符`)}</small>}
      </label>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="sform__actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? t('Sending…', 'भेजा जा रहा है…', '正在提交…') : t('Send', 'भेजें', '提交')}
        </button>
      </div>
    </form>
  )
}

/** The store as buyers know it, like a profile card; the form only opens on Edit. */
function StoreProfile({ store, onSaved }: { store: MyStore; onSaved: () => void }) {
  const { t, language } = useLocale()
  const { sellerApi } = useSeller()
  const [editing, setEditing] = useState(false)

  if (editing)
    return (
      <StoreForm
        initial={store}
        onSaved={() => {
          setEditing(false)
          onSaved()
        }}
        onCancel={() => setEditing(false)}
        submitLabel={t('Save changes', 'बदलाव सेव करें', '保存更改')}
      />
    )

  return (
    <section className="panel sprofile">
      <div className="cover">
        {store.cover && <Photo sources={[store.cover]} />}
        <PhotoButton
          wide
          photo={store.cover}
          title={t('Store background', 'स्टोर का बैकग्राउंड', '店铺背景图')}
          label={store.cover ? t('Change background', 'बैकग्राउंड बदलें', '更换背景') : t('Add background', 'बैकग्राउंड जोड़ें', '添加背景')}
          save={(f) => sellerApi.savePhoto('cover', f)}
          remove={() => sellerApi.removePhoto('cover')}
        />
      </div>
      <div className="sprofile__body">
        <span className="sprofile__avatar">
          <Face src={store.logo}>
            <span aria-hidden="true">{initialsOf(store.name)}</span>
          </Face>
          <PhotoButton
            photo={store.logo}
            title={t('Store photo', 'स्टोर की फ़ोटो', '店铺头像')}
            label={store.logo ? t('Change photo', 'फ़ोटो बदलें', '更换照片') : t('Add a photo', 'फ़ोटो जोड़ें', '添加照片')}
            save={(f) => sellerApi.savePhoto('logo', f)}
            remove={() => sellerApi.removePhoto('logo')}
          />
        </span>
        <div className="sprofile__main">
          <div className="sprofile__name">
            <h3>
              {store.name}
              <BadgeList store={store} />
            </h3>
            <span className="status status--good">{t('Open', 'खुला', '营业中')}</span>
          </div>
          <small className="muted">
            @{store.slug} · {store.country && countryName(store.country, language) + ' · '}
            {store.allowContact ? t('Buyer messages enabled','खरीदारों के संदेश चालू','已允许买家私信') : t('Buyer messages disabled','खरीदारों के संदेश बंद','已关闭买家私信')}
          </small>
          {store.about.trim() ? (
            <p className="sprofile__about">{store.about}</p>
          ) : (
            <p className="sprofile__about is-empty">
              {t(
                'No description yet. Tell buyers what you sell and how fast you deliver.',
                'अभी कोई जानकारी नहीं है। खरीदारों को बताएँ कि आप क्या बेचते हैं और कितनी जल्दी डिलीवर करते हैं।',
                '还没有简介。告诉买家你卖什么、发货有多快。',
              )}
            </p>
          )}
        </div>
        <div className="sprofile__edit">
          <Link to={`/store/${store.slug}`} className="btn btn--ghost">
            <Icon name="arrowUpRight" size={15} /> {t('View as buyer', 'खरीदार की तरह देखें', '以买家身份查看')}
          </Link>
          <button type="button" className="btn btn--primary" onClick={() => setEditing(true)}>
            <Icon name="edit" size={15} /> {t('Edit store', 'स्टोर एडिट करें', '编辑店铺')}
          </button>
        </div>
      </div>
    </section>
  )
}

/** Rarely needed things: opening one more store, and deleting this one. */
function StoreSettings({ store }: { store: MyStore }) {
  const { t } = useLocale()
  const { refreshMe, toast } = useStore()
  const { sellerApi } = useSeller()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Fold
        icon="settings"
        title={t('Store settings', 'स्टोर सेटिंग्स', '店铺设置')}
        note={t('More options for this store', 'इस स्टोर के और विकल्प', '此店铺的更多选项')}
      >
        <div className="ofields">
          <div className="danger-zone">
            <div>
              <h3>{t('Open another store', 'एक और स्टोर खोलें', '再开一家店铺')}</h3>
              <p>{t('It gets its own name, link and products.', 'उसका अपना नाम, लिंक और प्रोडक्ट होंगे।', '新店铺有自己的名称、链接和商品。')}</p>
            </div>
            <Link to="/sell?store=new" className="btn btn--ghost">
              <Icon name="plus" /> {t('New store', 'नया स्टोर', '新店铺')}
            </Link>
          </div>
          <div className="danger-zone">
            <div>
              <h3>{t('Delete this store', 'यह स्टोर डिलीट करें', '删除此店铺')}</h3>
              <p>{t('Removes the store and its products for good. Your own account stays.', 'स्टोर और उसके सारे प्रोडक्ट हमेशा के लिए हट जाएँगे। आपका अकाउंट बना रहेगा।', '永久删除店铺及其所有商品，你的个人账号会保留。')}</p>
            </div>
            <button type="button" className="btn btn--danger" onClick={() => setOpen(true)}>
              <Icon name="trash" /> {t('Delete store', 'स्टोर डिलीट करें', '删除店铺')}
            </button>
          </div>
        </div>
      </Fold>
      {open && (
        <DeleteDialog
          title={t(`Delete ${store.name}?`, `${store.name} डिलीट करें?`, `删除 ${store.name}？`)}
          points={[
            t('All products, followers and buyer chats of this store are removed.', 'इस स्टोर के सारे प्रोडक्ट, फ़ॉलोअर और खरीदारों की चैट हट जाएँगी।', '该店铺的所有商品、关注者和买家私信都会被删除。'),
            t('Past buyers keep their order pages and the codes you sent.', 'पुराने खरीदारों के ऑर्डर पेज और भेजे गए कोड उनके पास रहेंगे।', '以往买家仍可查看订单和已发送的兑换码。'),
            t('Deliver and settle every open order first.', 'पहले सारे बाकी ऑर्डर डिलीवर और पूरे करें।', '请先完成所有未结订单。'),
            t('This can’t be undone.', 'इसे वापस नहीं लाया जा सकता।', '此操作无法撤销。'),
          ]}
          label={t(`Type ${store.slug} to confirm`, `पक्का करने के लिए ${store.slug} लिखें`, `输入 ${store.slug} 以确认`)}
          match={store.slug}
          confirm={t('Delete store', 'स्टोर डिलीट करें', '删除店铺')}
          onClose={() => setOpen(false)}
          onConfirm={async (typed) => {
            await sellerApi.removeStore(store.id, typed)
            toast({ title: t('Store deleted', 'स्टोर डिलीट हो गया', '店铺已删除'), body: store.name, tone: 'success' })
            navigate('/sell', { replace: true })
            await refreshMe()
          }}
        />
      )}
    </>
  )
}

/** The store's own profile page in the Seller Center: separate from the seller's personal profile. */
export const SellProfile = scoped(SellProfilePanel)
function SellProfilePanel() {
  const { t } = useLocale()
  const { refreshMe } = useStore()
  const { store } = useSeller()
  if (!store || store.status !== 'approved') return <Navigate to="/sell" replace />
  return (
    <SellShell title={t('Store', 'स्टोर', '店铺')} sub={t('This is what buyers see about your store.', 'खरीदारों को आपके स्टोर के बारे में यही दिखता है।', '这是买家看到的店铺信息。')}>
      <StoreProfile store={store} onSaved={refreshMe} />
      <section className="panel sform">
        <h2 className="ssub">{t('Your store’s address', 'स्टोर का पता', '店铺链接')}</h2>
        <p className="sprofile__link">
          <code>
            {typeof location !== 'undefined' ? location.origin : ''}/store/{store.slug}
          </code>
          <Link to={`/store/${store.slug}`} className="btn btn--ghost btn--sm">
            {t('Open', 'खोलें', '打开')}
          </Link>
        </p>
        <small className="muted">
          {t('Share this link so buyers can see all your products in one place.', 'यह लिंक शेयर करें ताकि खरीदार आपके सारे प्रोडक्ट एक जगह देख सकें।', '分享此链接，买家即可在一处看到你的全部商品。')}
        </small>
      </section>
      <WalletForm />
      <StoreSettings key={store.id} store={store} />
    </SellShell>
  )
}

export const SellHome = scoped(SellHomePanel)
function SellHomePanel() {
  const { t } = useLocale()
  const openTitle = t('Open your store', 'अपना स्टोर खोलें', '开设店铺')
  const { me, refreshMe } = useStore()
  const { store, sellerApi, link } = useSeller()
  useTitle(store ? store.name : openTitle)
  const [countError, setCountError] = useState(false)
  const [retryCounts, setRetryCounts] = useState(0)
  const reconnects = useReconnects()
  const [counts, setCounts] = useState<{ live: number; review: number; drafts: number; toDeliver: number; products: number; delivered: number } | null>(null)

  useEffect(() => {
    if (store?.status !== 'approved') return
    let current = true
    setCountError(false)
    Promise.all([sellerApi.products(), sellerApi.orders()]).then(([p, o]) => {
      if (current) setCounts({
        live: p.products.filter((x) => x.status === 'active').length,
        review: p.products.filter((x) => shelfOf(x) === 'review').length,
        drafts: p.products.filter((x) => shelfOf(x) === 'draft').length,
        toDeliver: o.items.filter((i) => i.status === 'to_deliver').length,
        products: p.products.length,
        delivered: o.items.filter((i) => i.status === 'delivered').length,
      })
    }).catch(() => { if (current) setCountError(true) })
    return () => { current = false }
  }, [store, retryCounts, reconnects])
  const [wallet] = useMyWallet()

  if (store?.status === 'suspended') return <Suspended store={store} />

  if (!store || store.status !== 'approved') {
    const pending = store?.status === 'pending'
    const step = pending ? 2 : 1
    return (
      <main id="main" className="container page sapply">
        <header className="page__head">
          <div>
            <h1>{pending ? t('We are checking your store', 'हम आपका स्टोर जाँच रहे हैं', '正在审核你的店铺') : openTitle}</h1>
            <p>
              {pending
                ? t('You can start selling once we approve it.', 'मंज़ूरी मिलते ही आप बेचना शुरू कर सकते हैं।', '通过后即可开始销售。')
                : t('Fill this in. We check it, then you can start selling.', 'यह भरें। हम जाँच करेंगे, फिर आप बेचना शुरू कर सकते हैं।', '填写下面内容。我们审核后，你就可以开始销售。')}
            </p>
          </div>
        </header>
        <SwitchStore />
        <ol className="sapply__steps" aria-label={t('How it works', 'कैसे होता है', '流程')}>
          {[t('Fill in', 'जानकारी भरें', '填写'), t('We check it', 'हम जाँचते हैं', '我们审核'), t('Start selling', 'बेचना शुरू करें', '开始销售')].map((label, i) => (
            <li key={label} className={i + 1 < step ? 'is-done' : i + 1 === step ? 'is-now' : ''} aria-current={i + 1 === step ? 'step' : undefined}>
              {label}
            </li>
          ))}
        </ol>
        {pending ? (
          <section className="panel sform sapply__card">
            <span className="status status--wait">{t('Checking', 'जाँच जारी है', '审核中')}</span>
            <h2 className="ssub">{store.name}</h2>
            <p className="muted">/store/{store.slug}</p>
            <ApplicationReview store={store} />
            <small className="muted">{t('Questions? Use Support at the bottom right.', 'कोई सवाल? नीचे दाईं ओर सपोर्ट से पूछें।', '有问题？请点右下角的客服。')}</small>
          </section>
        ) : (
          <>
            {store?.status === 'rejected' && (
              <section className="panel sform sapply__rejected" role="alert">
                <b>{t('We could not approve your store yet', 'हम अभी आपका स्टोर मंज़ूर नहीं कर पाए', '你的店铺暂未通过审核')}</b>
                <p>{store.reviewNote}</p>
                <small>{t('Fix what we asked for, then send it again.', 'जो बताया गया है उसे ठीक करें, फिर दोबारा भेजें।', '按要求修改后重新提交。')}</small>
              </section>
            )}
            <ApplyForm key={store?.id ?? 'new'} initial={store ?? undefined} onSaved={refreshMe} />
          </>
        )}
        {store && <StoreSettings key={store.id} store={store} />}
      </main>
    )
  }

  // the one thing to do now: the first of these that applies
  const next: { title: string; line: string; button: string; to: string } | null = !me?.user?.emailVerified
    ? {
        title: t('Verify your email', 'अपना ईमेल सत्यापित करें', '验证你的邮箱'),
        line: t('It only takes a minute.', 'बस एक मिनट लगेगा।', '只需一分钟。'),
        button: t('Verify email', 'ईमेल सत्यापित करें', '验证邮箱'),
        to: '/verify?next=/sell',
      }
    : !counts
      ? null
      : counts.toDeliver
        ? {
            title: t(`${counts.toDeliver} ${counts.toDeliver === 1 ? 'order' : 'orders'} to deliver`, `${counts.toDeliver} ऑर्डर डिलीवर करने हैं`, `${counts.toDeliver} 个订单待发货`),
            line: t('Send the code or details to your buyer.', 'खरीदार को कोड या जानकारी भेजें।', '把兑换码或信息发给买家。'),
            button: t('Deliver now', 'अभी डिलीवर करें', '立即发货'),
            to: '/sell/orders',
          }
        : wallet === null && counts.products
        ? {
            title: t('Add your USDT wallet', 'अपना USDT वॉलेट जोड़ें', '添加你的 USDT 钱包'),
            line: t('We send the money from your sales there.', 'आपकी बिक्री का पैसा वहीं भेजा जाता है।', '你的销售收入会发送到那里。'),
            button: t('Add wallet', 'वॉलेट जोड़ें', '添加钱包'),
            to: '/sell/profile',
          }
        : !counts.products
          ? {
              title: t('Add your first product', 'अपना पहला प्रोडक्ट जोड़ें', '添加第一件商品'),
              line: t('It takes about two minutes.', 'लगभग दो मिनट लगते हैं।', '大约需要两分钟。'),
              button: t('Add product', 'प्रोडक्ट जोड़ें', '添加商品'),
              to: '/sell/products/new',
            }
          : !counts.live && counts.review
            ? {
                title: t('We are checking your product', 'हम आपका प्रोडक्ट जाँच रहे हैं', '正在审核你的商品'),
                line: t('It goes on sale as soon as we approve it.', 'मंज़ूरी मिलते ही यह बिक्री पर आ जाएगा।', '通过后会立即上架。'),
                button: t('See it', 'देखें', '查看'),
                to: '/sell/products?tab=review',
              }
          : !counts.live
            ? {
                title: t('Your product is not on sale yet', 'आपका प्रोडक्ट अभी बिक्री पर नहीं है', '你的商品还没有上架'),
                line: t('Put it on sale so buyers can find it.', 'इसे बिक्री पर लगाएँ ताकि खरीदार इसे देख सकें।', '上架后买家才能看到。'),
                button: counts.drafts ? t('Open drafts', 'ड्राफ़्ट खोलें', '打开草稿') : t('See my products', 'मेरे प्रोडक्ट देखें', '查看我的商品'),
                to: counts.drafts ? '/sell/products?tab=draft' : '/sell/products',
              }
            : {
                title: t('You’re all set', 'सब तैयार है', '一切就绪'),
                line: t('New orders will show up here.', 'नए ऑर्डर यहाँ दिखेंगे।', '新订单会显示在这里。'),
                button: t('Add product', 'प्रोडक्ट जोड़ें', '添加商品'),
                to: '/sell/products/new',
              }

  return (
    <SellShell title={t('Home', 'होम', '首页')}>
      {next ? (
        <section className="panel snext">
          <h2>{next.title}</h2>
          <p>{next.line}</p>
          <Link to={link(next.to)} className="btn btn--primary">
            {next.button}
          </Link>
        </section>
      ) : null}
      {countError ? (
        <div className="form-error" role="alert">
          {t('Could not load your numbers.', 'आपके आँकड़े लोड नहीं हो पाए।', '暂时无法加载数据。')}{' '}
          <button className="linkbtn" onClick={() => setRetryCounts(n => n+1)}>{t('Retry', 'फिर कोशिश करें', '重试')}</button>
        </div>
      ) : !counts ? (
        <Loading />
      ) : (
        <div className="sstats">
          <Link to={link('/sell/orders')} className={`panel sstat${counts.toDeliver ? ' is-hot' : ''}`}>
            <b className="tnum">{counts.toDeliver}</b>
            <span>{t('To deliver', 'डिलीवरी बाकी', '待发货')}</span>
          </Link>
          <Link to={link('/sell/products?tab=active')} className="panel sstat">
            <b className="tnum">{counts.live}</b>
            <span>{t('On sale', 'बिक्री पर', '在售')}</span>
          </Link>
          <Link to={link('/sell/orders')} className="panel sstat">
            <b className="tnum">{counts.delivered}</b>
            <span>{t('Delivered', 'डिलीवर हुए', '已送达')}</span>
          </Link>
          {counts.review > 0 && (
            <Link to={link('/sell/products?tab=review')} className="panel sstat">
              <b className="tnum">{counts.review}</b>
              <span>{t('In review', 'जाँच में', '审核中')}</span>
            </Link>
          )}
          {counts.drafts > 0 && (
            <Link to={link('/sell/products?tab=draft')} className="panel sstat">
              <b className="tnum">{counts.drafts}</b>
              <span>{t('Drafts', 'ड्राफ़्ट', '草稿')}</span>
            </Link>
          )}
        </div>
      )}
    </SellShell>
  )
}

/* ------------------------------- Products ------------------------------- */

function useListingStatus() {
  const { t } = useLocale()
  const labels: Record<Product['status'], [string, string]> = {
    active: [t('On sale', 'बिक्री पर', '在售'), 'status--good'],
    draft: [t('Draft', 'ड्राफ़्ट', '草稿'), ''],
    hidden: [t('Taken down by admin', 'एडमिन ने हटाया', '已被管理员下架'), 'status--bad'],
  }
  return labels
}

export const SellProducts = scoped(SellProductsPanel)
function SellProductsPanel() {
  const { sellerApi, link } = useSeller()
  const { t, money, category } = useLocale()
  const labels = useListingStatus()
  const { toast } = useStore()
  const [params, setParams] = useSearchParams()
  const asked = (['all', 'active', 'review', 'draft', 'hidden'] as const).find((k) => k === params.get('tab')) ?? 'all'
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [list, setList] = useState<Product[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const { remove, withdraw } = useDraftActions()
  const act = async (p: Product, work: (p: Product) => Promise<boolean>) => {
    setBusy(p.id)
    if (await work(p)) await load()
    setBusy('')
  }

  const load = () =>
    sellerApi
      .products()
      .then((r) => {
        setList(r.products)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  const reconnects = useReconnects()
  useEffect(() => {
    load()
  }, [reconnects])

  // An admin's answer moves a product to another tab by itself.
  usePoll(() => !busy && sellerApi.products().then((r) => setList(r.products), () => undefined), list !== null)

  const toggle = async (p: Product) => {
    const live = p.status === 'active'
    setBusy(p.id)
    try {
      const result=await sellerApi.setStatus(p.id, live ? 'draft' : 'active')
      supportMoved()
      toast({ title: result.product.reviewState==='pending'?'Submitted for review': live ? t('Product is off sale', 'प्रोडक्ट बिक्री से हटा दिया गया', '商品已下架') : t('Product is on sale', 'प्रोडक्ट बिक्री पर है', '商品已上架'), tone: 'success' })
      await load()
    } catch (e) {
      toast({ title: (e as Error).message, tone: 'error' })
    } finally {
      setBusy('')
    }
  }
  const setTab = (k: string) =>
    setParams(
      (old) => {
        const n = new URLSearchParams(old)
        if (k === 'all') n.delete('tab')
        else n.set('tab', k)
        return n
      },
      { replace: true },
    )

  const all = list ?? []
  const count = (s: Shelf) => all.filter((p) => shelfOf(p) === s).length
  // an emptied tab is hidden, so fall back to All
  const tab = asked !== 'all' && count(asked) ? asked : 'all'
  const filters = all.length > 8
  const needle = filters ? q.trim().toLowerCase() : ''
  const shown = all.filter(
    (p) =>
      (tab === 'all' || shelfOf(p) === tab) &&
      (!filters || !cat || p.category === cat) &&
      (!needle || `${p.title} ${p.brand}`.toLowerCase().includes(needle)),
  )
  const usedCats = [...new Set(all.map((p) => p.category))]
  const price = t('Price', 'कीमत', '价格')
  const stockLabel = t('Stock', 'स्टॉक', '库存')
  const soldLabel = t('Sold', 'बिके', '已售')
  const onSale = t('On sale', 'बिक्री पर', '上架')
  const add = t('Add product', 'प्रोडक्ट जोड़ें', '添加商品')

  return (
    <NeedStore>
      <SellShell
        title={t('My products', 'मेरे प्रोडक्ट', '我的商品')}
        sub={all.length ? t('Switch a product on to sell it, off to pause it.', 'बेचने के लिए प्रोडक्ट चालू करें, रोकने के लिए बंद करें।', '打开开关即上架，关闭即暂停。') : undefined}
        action={
          <div className="sform__actions">
            <Link to={link('/sell/categories')} className="btn btn--ghost">
              <Icon name="grid" size={16} /> {t('Categories', 'श्रेणियाँ', '分类')}
            </Link>
            {all.length > 0 && (
              <Link to={link('/sell/products/new')} className="btn btn--primary">
                <Icon name="plus" size={16} /> {add}
              </Link>
            )}
          </div>
        }
      >
        {error ? (
          <p className="form-error">{error}</p>
        ) : !list ? (
          <Loading />
        ) : !list.length ? (
          <section className="panel page-empty">
            <h2>{t('No products yet', 'अभी कोई प्रोडक्ट नहीं', '暂无商品')}</h2>
            <p>{t('Add your first one. It takes about two minutes.', 'अपना पहला प्रोडक्ट जोड़ें। लगभग दो मिनट लगते हैं।', '添加第一件商品，大约两分钟。')}</p>
            <Link to={link('/sell/products/new')} className="btn btn--primary">
              {add}
            </Link>
          </section>
        ) : (
          <section className="panel soffers">
            <div className="soffers__bar">
              <div className="soffers__tabs" role="tablist">
                {(
                  [
                    ['all', t('All', 'सभी', '全部'), all.length],
                    ['active', t('On sale', 'बिक्री पर', '在售'), count('active')],
                    ['review', t('In review', 'जाँच में', '审核中'), count('review')],
                    ['draft', t('Drafts', 'ड्राफ़्ट', '草稿'), count('draft')],
                    ['hidden', t('Taken down', 'हटाए गए', '已下架'), count('hidden')],
                  ] as const
                )
                  .filter(([k, , n]) => k === 'all' || n > 0)
                  .map(([k, label, n]) => (
                    <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>
                      {label} <span>{n}</span>
                    </button>
                  ))}
              </div>
              {filters && (
                <div className="soffers__filters">
                  {usedCats.length > 1 && (
                    <Select sheet value={cat} onChange={setCat} label={t('Category', 'श्रेणी', '分类')} options={[
                      { value:'', label:t('All categories', 'सभी श्रेणियाँ', '全部分类') },
                      ...usedCats.map(c=>({value:c,label:category(c).name})),
                    ]}/>
                  )}
                  <label className="soffers__search">
                    <Icon name="search" size={16} />
                    <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search your products', 'अपने प्रोडक्ट खोजें', '搜索商品')} placeholder={t('Search your products', 'अपने प्रोडक्ट खोजें', '搜索商品')} />
                  </label>
                </div>
              )}
            </div>
            {shown.length ? (
              <div className="table-wrap">
                <table className="table soffers__table stack">
                  <thead>
                    <tr>
                      <th>{t('Product', 'प्रोडक्ट', '商品')}</th>
                      <th>{price}</th>
                      <th>{stockLabel}</th>
                      <th>{soldLabel}</th>
                      <th>{onSale}</th>
                      <th aria-label={t('Actions', 'कार्रवाई', '操作')} />
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((p) => {
                      const [label, cls] = labels[p.status]
                      const prices = p.variants.map((v) => v.price)
                      const stock = p.variants.reduce((n, v) => n + v.stock, 0)
                      const live = p.status === 'active'
                      return (
                        <tr key={p.id}>
                          <td className="stack__wide">
                            <div className="srow">
                              <span className="srow__thumb" style={stageTint(p.category)}>
                                <ProductImage image={p.image} category={p.category} size="sm" seed={p.brand} />
                              </span>
                              {/* only a product on sale has a public page */}
                              <Link to={live ? `/p/${p.slug}` : link(`/sell/products/${p.id}`)}>
                                <b>{p.title}</b>
                              </Link>
                            </div>
                          </td>
                          <td className="tnum" data-label={price}>
                            {prices.length ? (Math.min(...prices) === Math.max(...prices) ? money(prices[0]) : `${money(Math.min(...prices))} – ${money(Math.max(...prices))}`) : '–'}
                          </td>
                          <td className={'tnum' + (live && !stock ? ' is-warn' : '')} data-label={stockLabel}>{live && !stock ? t('Sold out', 'स्टॉक ख़त्म', '已售罄') : stock}</td>
                          <td className="tnum" data-label={soldLabel}>{p.sold}</td>
                          <td>
                            {p.status!=='hidden' && p.reviewState!=='approved' ? (
                              p.reviewState==='pending'? <span className="status status--wait">{t('In review', 'जाँच में', '审核中')}</span> :
                              <>
                                <button className="btn btn--ghost btn--sm" disabled={busy===p.id} onClick={()=>toggle(p)}>{p.reviewState==='changes'?'Resubmit':'Submit for review'}</button>{' '}
                                {p.reviewState==='changes' && <small className="srow__why">{t('Declined', 'अस्वीकृत', '未通过')}{p.reviewNote && ': ' + p.reviewNote}</small>}
                              </>
                            ) : p.status === 'hidden' ? (
                              <span className={`status ${cls}`}>{label}</span>
                            ) : (
                              <label className="sswitch" title={live ? t('On sale: click to pause', 'बिक्री पर: रोकने के लिए क्लिक करें', '在售：点击暂停') : t('Draft: click to put on sale', 'ड्राफ़्ट: बिक्री पर लगाने के लिए क्लिक करें', '草稿：点击上架')}>
                                <input type="checkbox" role="switch" checked={live} disabled={busy === p.id} onChange={() => toggle(p)} />
                                <i aria-hidden="true" />
                                <span>{label}</span>
                              </label>
                            )}
                          </td>
                          <td className="stack__end">
                            <div className="sactions">
                            {shelfOf(p) === 'draft' && (
                              <button type="button" className="btn btn--danger btn--sm" disabled={busy === p.id} onClick={() => act(p, remove)} aria-label={t(`Delete ${p.title}`, `${p.title} मिटाएँ`, `删除 ${p.title}`)}>
                                {t('Delete', 'मिटाएँ', '删除')}
                              </button>
                            )}
                            {shelfOf(p) === 'review' && (
                              <button type="button" className="btn btn--ghost btn--sm" disabled={busy === p.id} onClick={() => act(p, withdraw)}>
                                {t('Cancel review', 'जाँच रद्द करें', '取消审核')}
                              </button>
                            )}
                            <Link to={link(`/sell/products/${p.id}`)} className="btn btn--ghost btn--sm" aria-label={t(`Edit ${p.title}`, `${p.title} बदलें`, `编辑 ${p.title}`)}>
                              {t('Edit', 'बदलें', '编辑')}
                            </Link>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="soffers__none">{t('No products match.', 'कोई प्रोडक्ट नहीं मिला।', '没有匹配的商品。')}</p>
            )}
          </section>
        )}
      </SellShell>
    </NeedStore>
  )
}

/* -------------------------------- Editor -------------------------------- */

interface Draft {
  title: string
  brand: string
  category: CategoryId
  region: string
  platform: string
  delivery: Delivery
  eta: string
  variantLabel: string
  description: string
  highlights: string
  redeem: string
  specs: string
  /** the first one is shown in every list */
  photos: string[]
  /** `was`: the stock when this form was filled in */
  variants: { id?: string; label: string; price: string; mrp: string; stock: string; was?: number; entries?: string[] }[]
}

/** The server refuses more. */
const MAX_PHOTOS = 8

const blank: Draft = {
  title: '',
  brand: '',
  category: '',
  region: '',
  platform: '',
  delivery: 'manual',
  eta: '',
  variantLabel: 'Option',
  description: '',
  highlights: '',
  redeem: '',
  specs: '',
  photos: [],
  variants: [{ label: '', price: '', mrp: '', stock: '1' }],
}

const lines = (s: string) =>
  s
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)

function toDraft(p: Product): Draft {
  return {
    title: p.title,
    brand: p.brand,
    category: p.category,
    region: p.region,
    platform: p.platform ?? '',
    delivery: p.delivery,
    eta: p.eta,
    variantLabel: p.variantLabel,
    description: p.description,
    highlights: p.highlights.join('\n'),
    redeem: p.redeem.join('\n'),
    specs: p.specs.map(([k, v]) => `${k}: ${v}`).join('\n'),
    photos: p.image ? [p.image, ...p.images] : [],
    // an MRP is only kept when it really is a discount
    variants: p.variants.length
      ? p.variants.map((v) => ({ id: v.id, label: v.label, price: String(v.price), mrp: v.mrp > v.price ? String(v.mrp) : '', stock: String(v.stock), was: v.stock }))
      : blank.variants,
  }
}

const toSpecs = (text: string) =>
  lines(text).map((l) => {
    const i = l.indexOf(':')
    return (i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim() || '–'] : [l, '–']) as [string, string]
  })

function toInput(d: Draft): ProductInput {
  return {
    title: d.title,
    brand: d.brand,
    category: d.category,
    region: d.region,
    platform: d.platform.trim() || null,
    delivery: d.delivery,
    eta: d.delivery==='instant'?'Instant':d.eta,
    variantLabel: d.variantLabel.trim() || 'Option',
    description: d.description,
    highlights: lines(d.highlights),
    redeem: lines(d.redeem),
    specs: toSpecs(d.specs),
    image: d.photos[0] ?? null,
    images: d.photos.slice(1),
    variants: d.variants.map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      // a single unnamed option is "Standard"
      label: v.label.trim() || (d.variants.length === 1 ? 'Standard' : v.label),
      price: Number(v.price),
      // an empty MRP means "no discount": same as the price
      mrp: Number(v.mrp || v.price),
      stock: Number(v.stock || 0),
      stockWas: v.was,
      entries: d.delivery==='instant'?v.entries?.filter(x=>x.trim()):undefined,
    })),
  }
}

/** An existing product with more than one plain price opens with the full table. */
const needsTable = (d: Draft) =>
  d.variants.length > 1 || Boolean(d.variants[0].mrp) || !['', 'Standard'].includes(d.variants[0].label) || !['', 'Option'].includes(d.variantLabel)

/** A field and what is wrong with it, in the order the fields appear on the page. */
type Problem = [string, string]

const MORE_FIELDS = ['region', 'platform', 'highlights', 'redeem', 'specs']

function findProblems(d: Draft, t: ReturnType<typeof useLocale>['t']): Problem[] {
  const found: Problem[] = []
  const need = (bad: boolean, key: string, text: string) => {
    if (bad) found.push([key, text])
  }
  const tooMany = (list: string[], count: number, length: number) => list.length > count || list.some((x) => x.length > length)

  need(!d.category, 'category', t('Pick what you are selling.', 'चुनें कि आप क्या बेच रहे हैं।', '请选择分类。'))
  need(d.title.trim().length < 3, 'title', t('Write a product title, at least 3 letters.', 'प्रोडक्ट का नाम लिखें, कम से कम 3 अक्षर।', '请填写商品标题，至少 3 个字符。'))
  need(!d.brand.trim(), 'brand', t('Write the game or brand.', 'गेम या ब्रांड लिखें।', '请填写游戏或品牌。'))
  d.variants.forEach((v, i) => {
    const price = Number(v.price)
    need(d.variants.length > 1 && !v.label.trim(), `v${i}.label`, t('Give this option a name.', 'इस विकल्प का नाम लिखें।', '请给这个选项起个名称。'))
    need(price < 1 || price > 10_000_000, `v${i}.price`, t('Enter a price from ₹1 to ₹1,00,00,000.', '₹1 से ₹1,00,00,000 के बीच कीमत लिखें।', '请输入 1 到 10,000,000 之间的价格。'))
    need(Boolean(v.mrp) && (Number(v.mrp) < price || Number(v.mrp) > 10_000_000), `v${i}.mrp`, t('MRP can’t be lower than the price. Or leave it empty.', 'MRP कीमत से कम नहीं हो सकती। या इसे खाली छोड़ें।', '原价不能低于售价，也可以留空。'))
    need(d.delivery==='manual' && (!v.stock || Number(v.stock) > 1_000_000), `v${i}.stock`, t('Enter how many you have, 0 or more.', 'लिखें कि आपके पास कितने हैं, 0 या ज़्यादा।', '请填写库存数量，0 或以上。'))
  })
  need(tooMany(lines(d.highlights), 10, 200), 'highlights', t('Up to 10 lines, 200 letters each.', 'ज़्यादा से ज़्यादा 10 लाइन, हर एक 200 अक्षर तक।', '最多 10 行，每行不超过 200 个字符。'))
  need(tooMany(lines(d.redeem), 12, 300), 'redeem', t('Up to 12 lines, 300 letters each.', 'ज़्यादा से ज़्यादा 12 लाइन, हर एक 300 अक्षर तक।', '最多 12 行，每行不超过 300 个字符。'))
  const specs = toSpecs(d.specs)
  need(specs.length > 20 || specs.some(([k, v]) => !k || k.length > 60 || v.length > 200), 'specs', t('Up to 20 lines, written as “name: value”. Keep names short.', 'ज़्यादा से ज़्यादा 20 लाइन, “नाम: जानकारी” जैसे। नाम छोटा रखें।', '最多 20 行，格式为“名称: 值”，名称请简短。'))
  return found
}

/** The server answers "path: message"; this finds the field that path belongs to. */
function serverProblem(message: string): Problem | null {
  const hit = /^(\w+)((?:\.\w+)*): (.+)$/.exec(message)
  if (!hit) return null
  const [, name, rest, text] = hit
  const [, a, b] = rest.split('.')
  if (name === 'variants') return [a ? `v${a}.${b ?? 'price'}` : 'v0.mrp', text]
  return ['category', 'title', 'brand', 'eta', ...MORE_FIELDS].includes(name) ? [name, text] : null
}

export const ProductEditor = scoped(ProductEditorPanel)
function ProductEditorPanel() {
  const { sellerApi, link } = useSeller()
  const { t, category, money } = useLocale()
  const labels = useListingStatus()
  const cats = useCategories()
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { toast } = useStore()
  // Coming from a category page, that category is already chosen.
  const [start] = useState<Draft>(() => ({ ...blank, category: params.get('category') ?? '' }))
  const form = useRef<HTMLFormElement>(null)
  const [draft, setDraft] = useState<Draft | null>(id ? null : start)
  const [saved, setSaved] = useState(id ? '' : JSON.stringify(start))
  const [product, setProduct] = useState<Product | null>(null)
  const [busy, setBusy] = useState<'' | 'draft' | 'publish' | 'save' | 'unpublish' | 'copy' | 'delete'>('')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [imageError, setImageError] = useState('')
  /** false: one price and one stock box. true: the full table of options */
  const [table, setTable] = useState(false)
  const [more, setMore] = useState(false)
  /** after the first try to save, say what is missing next to each field */
  const [tried, setTried] = useState(false)
  const [refused, setRefused] = useState<Problem | null>(null)
  const [focusKey, setFocusKey] = useState('')
  const status = product?.status ?? 'draft'
  /** how the saved product is sent: only then does its stock count saved units */
  const [sent, setSent] = useState<Delivery>()
  const ready = (v: Draft['variants'][number]) => (sent === 'instant' ? (v.was ?? 0) : 0) + (v.entries?.filter((x) => x.trim()).length ?? 0)

  const reconnects = useReconnects()
  const loadedId = useRef('')
  useEffect(() => {
    // once loaded, a reconnect must not overwrite what the seller is typing
    if (!id || loadedId.current === id) return
    sellerApi
      .product(id)
      .then((r) => {
        loadedId.current = id
        setError('')
        const d = toDraft(r.product)
        setDraft(d)
        setSaved(JSON.stringify(d))
        setProduct(r.product)
        setSent(r.product.delivery)
        setTable(needsTable(d))
      })
      .catch((e: Error) => setError(e.message))
  }, [id, reconnects])

  // runs after the box holding the field has opened
  useEffect(() => {
    if (!focusKey) return
    const box = form.current?.querySelector<HTMLElement>(`[data-field="${focusKey}"]`)
    const el = box?.matches('input, textarea') ? box : box?.querySelector<HTMLElement>('input:enabled, textarea, button')
    el?.focus({ preventScroll: true })
    ;(el ?? box)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    setFocusKey('')
  }, [focusKey])

  const dirty = Boolean(draft) && JSON.stringify(draft) !== saved
  // No browser "Leave site?" popup here on purpose: the site never shows browser popups.
  // Cancel inside the page still asks with the site's own box.

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    setRefused(null)
    setDraft((d) => (d ? { ...d, [k]: v } : d))
  }
  const setVariant = (i: number, k: keyof Draft['variants'][number], v: string) => {
    setRefused(null)
    setDraft((d) => (d ? { ...d, variants: d.variants.map((x, j) => (j === i ? { ...x, [k]: v } : x)) } : d))
  }
  const setDelivery = (delivery: Delivery) => {
    setRefused(null)
    setDraft((d) => (d ? { ...d, delivery, eta: delivery === 'manual' && d.eta === 'Instant' ? blank.eta : d.eta } : d))
  }
  const addOption = () => draft && set('variants', [...draft.variants, { label: '', price: '', mrp: '', stock: '1' }])

  /** One after another, so a slow connection is not split up and the photos keep the order they were picked in. */
  const upload = async (files: File[]) => {
    const room = MAX_PHOTOS - (draft?.photos.length ?? 0)
    if (!files.length) return
    setUploading(true)
    setImageError(files.length > room ? t(`A product can have at most ${MAX_PHOTOS} photos.`, `एक प्रोडक्ट में ज़्यादा से ज़्यादा ${MAX_PHOTOS} फ़ोटो हो सकती हैं।`, `每件商品最多 ${MAX_PHOTOS} 张照片。`) : '')
    try {
      for (const file of files.slice(0, room)) {
        const { url } = await sellerApi.upload(file)
        setDraft((d) => d && { ...d, photos: [...d.photos, url] })
      }
    } catch (e) {
      setImageError((e as Error).message)
    } finally {
      setUploading(false)
    }
  }

  const problems: Problem[] = draft ? findProblems(draft, t) : []
  const errors: Record<string, string> = tried ? Object.fromEntries(problems) : {}
  if (refused) errors[refused[0]] ??= refused[1]

  const show = (key: string) => {
    if (MORE_FIELDS.includes(key)) setMore(true)
    if (/^v\d+\.(label|mrp)$/.test(key)) setTable(true)
    setFocusKey(key)
  }

  /** a new product that is saved already, though the step after it failed */
  const made = useRef('')
  const save = async (mode: 'draft' | 'publish' | 'save' | 'unpublish') => {
    if (!draft) return
    setTried(true)
    setRefused(null)
    setError('')
    if(mode==='publish' && !draft.description.trim()){ setError('Describe the product before submitting it.');return show('description') }
    if (problems.length) return show(problems[0][0])
    setBusy(mode)
    try {
      const input = toInput(draft)
      const saved = id || made.current
      let item = saved ? (await sellerApi.update(saved, input)).product : (await sellerApi.create(input)).product
      made.current = item.id
      setSent(item.delivery)
      // Saved. Should the next step fail, a second try must not count the same change of stock again.
      setDraft((d) => d && { ...d, variants: d.variants.map((v, i) => (item.variants[i] ? { ...v, entries:undefined, id: item.variants[i].id, stock: String(item.variants[i].stock), was: item.variants[i].stock } : v)) })
      if (mode === 'publish' && item.status === 'draft') item = (await sellerApi.setStatus(item.id, 'active')).product
      if (mode === 'unpublish' && item.status === 'active') item = (await sellerApi.setStatus(item.id, 'draft')).product
      setSaved(JSON.stringify(draft))
      supportMoved()
      const title = {
        draft: shelfOf(item) === 'review' ? t('Changes saved', 'बदलाव सेव हुए', '更改已保存') : t('Draft saved', 'ड्राफ़्ट सेव हुआ', '草稿已保存'),
        publish: item.reviewState==='pending'?'Submitted for review':t('Product is on sale', 'प्रोडक्ट बिक्री पर है', '商品已上架'),
        save: item.reviewState==='new'?'Saved as a draft. Submit the changed product for review.':t('Changes saved', 'बदलाव सेव हुए', '更改已保存'),
        unpublish: t('Taken off sale and saved as a draft', 'बिक्री से हटाकर ड्राफ़्ट में सेव किया', '已下架并存为草稿'),
      }[mode]
      toast({ title, body: item.title, tone: 'success' })
      navigate(link('/sell/products' + (item.status === 'draft' ? '?tab=' + shelfOf(item) : '')), { replace: true })
    } catch (x) {
      const message = (x as Error).message
      const at = serverProblem(message)
      if (at) {
        setRefused(at)
        show(at[0])
      } else {
        setError(message)
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    } finally {
      setBusy('')
    }
  }

  const mayLeave = async () =>
    !dirty ||
    ask({
      title: t('Leave without saving?', 'सेव किए बिना जाएँ?', '不保存就离开？'),
      body: t('Your changes will be lost.', 'आपके बदलाव मिट जाएँगे।', '你的更改将丢失。'),
      confirm: t('Leave', 'जाएँ', '离开'),
      cancel: t('Keep editing', 'एडिट करते रहें', '继续编辑'),
      danger: true,
    })
  const leave = async (to: string) => {
    if (await mayLeave()) navigate(link(to), { replace: true })
  }
  // the site's Back button asks the same question as Cancel
  useEffect(() => guardLeave(mayLeave))

  const copy = async () => {
    if (!product || !(await mayLeave())) return
    setBusy('copy')
    try {
      const input = toInput(toDraft(product))
      await sellerApi.create({ ...input, title: `${product.title} (copy)`.slice(0, 140), variants: input.variants.map(({ id: _, ...v }) => v) })
      toast({ title: t('Copy saved as a draft', 'कॉपी ड्राफ़्ट में सेव हुई', '副本已存为草稿'), tone: 'success' })
      navigate(link('/sell/products?tab=draft'), { replace: true })
    } catch (e) {
      toast({ title: (e as Error).message, tone: 'error' })
      setBusy('')
    }
  }

  const drafts = useDraftActions()
  const remove = async () => {
    if (!product) return
    setBusy('delete')
    if (await drafts.remove(product)) navigate(link('/sell/products'), { replace: true })
    else setBusy('')
  }

  /** marks an input so that its message is read out and it can be scrolled to */
  const mark = (key: string) => ({
    'data-field': key,
    'aria-invalid': errors[key] ? true : undefined,
    'aria-describedby': errors[key] ? 'err-' + key : undefined,
  })
  const note = (key: string) =>
    errors[key] ? (
      <small className="oerr" id={'err-' + key}>
        {errors[key]}
      </small>
    ) : null

  const prices = draft?.variants.map((v) => Number(v.price)).filter((n) => n > 0) ?? []
  const disabled = Boolean(busy) || uploading
  const saving = t('Saving…', 'सेव हो रहा है…', '正在保存…')

  return (
    <NeedStore>
      <SellShell
        title={id ? t('Edit product', 'प्रोडक्ट बदलें', '编辑商品') : t('Add product', 'प्रोडक्ट जोड़ें', '添加商品')}
        sub={id && product ? shelfOf(product) === 'review' ? <span className="status status--wait">{t('In review', 'जाँच में', '审核中')}</span> : <span className={`status ${labels[status][1]}`}>{labels[status][0]}</span> : undefined}
      >
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        {!draft ? (
          error ? null : <Loading />
        ) : (
          <form
            ref={form}
            noValidate
            className="oeditor"
            onSubmit={(e) => {
              e.preventDefault()
              void save(status === 'active' ? 'save' : 'draft')
            }}
          >
            <div className="oeditor__main">
              {product?.reviewState === 'changes' && product.reviewNote && (
                <p className="form-error">
                  {t('Declined:', 'अस्वीकृत:', '未通过：')} {product.reviewNote}
                </p>
              )}
              <p className="review-help">Each new listing needs approval. You can pause, restock and change prices after approval. Changing the product or its options requires a fresh review.</p>
              <section className="panel sform">
                <div className="ofield" data-field="category">
                  <div className="ocategory-head">
                    <h2 className="ssub">{t('Category', 'श्रेणी', '分类')}</h2>
                    <button type="button" className="btn btn--ghost" disabled={disabled} onClick={() => leave('/sell/categories?new=1')}>
                      <Icon name="plus" size={16} /> {t('Request a category', 'नई श्रेणी माँगें', '申请新分类')}
                    </button>
                  </div>
                  {note('category')}
                  {cats.length ? (
                    <div className="ocats" role="group" aria-label={t('Category', 'श्रेणी', '分类')} aria-describedby={errors.category ? 'err-category' : undefined}>
                      {cats.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          aria-pressed={draft.category === c.id}
                          className={'ocat' + (draft.category === c.id ? ' is-on' : '')}
                          style={{ ['--tint' as string]: c.tint }}
                          onClick={() => set('category', draft.category === c.id ? '' : c.id)}
                        >
                          <span className="ocat__icon">
                            <CategoryIcon id={c.id} size={28} />
                          </span>
                          <b>{c.name}</b>
                          {draft.category === c.id && <Icon name="check" size={16} strokeWidth={2.4} className="ocat__tick" />}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="muted">{t('There are no categories yet. An admin has to add one first.', 'अभी कोई श्रेणी नहीं है। पहले एडमिन को एक जोड़नी होगी।', '目前还没有分类，需要管理员先添加。')}</p>
                  )}
                  {draft.category && !cats.some((c) => c.id === draft.category) && (
                    <p className="form-error">
                      {t(`“${category(draft.category).name}” no longer exists. Pick another one.`, `“${category(draft.category).name}” अब मौजूद नहीं है। दूसरी चुनें।`, `“${category(draft.category).name}”分类已不存在，请另选。`)}
                    </p>
                  )}
                </div>
                <label className="field">
                  <span>{t('Product title', 'प्रोडक्ट का नाम', '商品标题')}</span>
                  <Grow oneLine {...mark('title')} value={draft.title} onChange={(e) => set('title', e.target.value)} required maxLength={140} placeholder={t('e.g. Steam Wallet Gift Card (India)', 'जैसे Steam Wallet गिफ़्ट कार्ड (भारत)', '例如 Steam 钱包礼品卡（印度）')} />
                  {note('title')}
                </label>
                <label className="field">
                  <span>{t('Game or brand', 'गेम या ब्रांड', '游戏或品牌')}</span>
                  <Grow oneLine {...mark('brand')} value={draft.brand} onChange={(e) => set('brand', e.target.value)} required maxLength={60} placeholder="Steam, BGMI, Netflix…" />
                  {note('brand')}
                </label>
                  <label className="field">
                    <span>{t('Description · required for review', 'विवरण', '商品描述')}</span>
                    <textarea {...mark('description')} value={draft.description} onChange={(e) => set('description', e.target.value)} rows={4} placeholder="What does the buyer receive? Include restrictions, validity and redemption steps. Never put private codes here." maxLength={5000} />
                    {note('description')}
                  </label>
                <div className="field" role="group" aria-label={t('Photos', 'फ़ोटो', '照片')}>
                  <span>
                    {t('Photos', 'फ़ोटो', '照片')} <span className="tnum">{draft.photos.length}/{MAX_PHOTOS}</span>
                  </span>
                  <ul className="sphotos">
                    {draft.photos.map((url, i) => (
                      <li key={url}>
                        <Photo sources={smallFirst(url)} />
                        {i === 0 ? (
                          <span className="sphotos__first">{t('Main', 'मुख्य', '主图')}</span>
                        ) : (
                          <button type="button" className="sphotos__first" disabled={uploading} onClick={() => set('photos', [url, ...draft.photos.filter((x) => x !== url)])}>
                            {t('Make main', 'मुख्य बनाएँ', '设为主图')}
                          </button>
                        )}
                        <button type="button" className="sphotos__x" disabled={uploading} aria-label={t(`Remove photo ${i + 1}`, `फ़ोटो ${i + 1} हटाएँ`, `移除第 ${i + 1} 张照片`)} onClick={() => set('photos', draft.photos.filter((x) => x !== url))}>
                          <Icon name="x" size={15} strokeWidth={2.2} />
                        </button>
                      </li>
                    ))}
                    {draft.photos.length < MAX_PHOTOS && (
                      <li>
                        <label className="sphotos__add">
                          <Icon name="camera" size={22} />
                          {uploading ? t('Uploading…', 'अपलोड हो रहा है…', '正在上传…') : draft.photos.length ? t('Add more', 'और जोड़ें', '继续添加') : t('Add photos', 'फ़ोटो जोड़ें', '添加照片')}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            multiple
                            className="sr-only"
                            disabled={uploading}
                            onChange={(e) => {
                              const files = [...(e.target.files ?? [])]
                              e.target.value = '' // the same photo can be picked again
                              void upload(files)
                            }}
                          />
                        </label>
                      </li>
                    )}
                  </ul>
                  <small>{t('Optional. You can pick several at once. PNG, JPG or WebP. We make them smaller for you.', 'वैकल्पिक। एक साथ कई चुन सकते हैं। PNG, JPG या WebP। हम इन्हें अपने आप छोटा कर देते हैं।', '选填，可一次选择多张。PNG、JPG 或 WebP，我们会自动压缩。')}</small>
                  {imageError && (
                    <small className="oerr" role="alert">
                      {imageError}
                    </small>
                  )}
                </div>
              </section>

              <section className="panel sform">
                <h2 className="ssub">{t('Price', 'कीमत', '价格')}</h2>
                <small className="muted">Enter a price in any currency. Listings are saved to the nearest rupee. Other amounts follow the current rate.</small>
                {!table ? (
                  <>
                    <PriceEntry field="v0.price" value={draft.variants[0].price} change={v=>setVariant(0,'price',v)}/>
                    {note('v0.price')}
                    <div className="sgrid">
                      <label className="field">
                        <span>{t('How many do you have?', 'आपके पास कितने हैं?', '你有多少件？')}</span>
                        <input {...mark('v0.stock')} inputMode="numeric" readOnly={draft.delivery==='instant'} value={draft.delivery==='instant'?ready(draft.variants[0]):draft.variants[0].stock} onChange={(e) => setVariant(0, 'stock', e.target.value.replace(/\D/g, ''))} required />
                        {note('v0.stock')}
                      </label>
                    </div>
                    <button type="button" className="slink" onClick={() => setTable(true)}>
                      {t('Add more options or a discount', 'और विकल्प या छूट जोड़ें', '添加更多选项或折扣')}
                    </button>
                  </>
                ) : (
                  <>
                    <label className="field sform__narrow">
                      <span>{t('Name of the choice', 'विकल्प किस चीज़ का है', '选项名称')}</span>
                      <input value={draft.variantLabel} onChange={(e) => set('variantLabel', e.target.value)} maxLength={40} placeholder={t('Amount, Pack, Plan…', 'राशि, पैक, प्लान…', '面值、礼包、套餐…')} />
                    </label>
                    <div className="svariants">
                      <div className="svariants__head" aria-hidden="true">
                        <span>{draft.variantLabel || t('Option', 'विकल्प', '选项')}</span>
                        <span>{t('MRP (₹)', 'MRP (₹)', '原价 (₹)')}</span>
                        <span>{t('Stock', 'स्टॉक', '库存')}</span>
                        <span />
                      </div>
                      {draft.variants.map((v, i) => (
                        <div key={v.id ?? `new-${i}`} className="svariants__row">
                          <input {...mark(`v${i}.label`)} aria-label={t('Option', 'विकल्प', '选项')} value={v.label} onChange={(e) => setVariant(i, 'label', e.target.value)} maxLength={60} placeholder={draft.variants.length === 1 ? 'Standard' : t('₹500 card, 660 UC…', '₹500 का कार्ड, 660 UC…', '₹500 礼品卡、660 UC…')} />
                          <input {...mark(`v${i}.mrp`)} aria-label={t('MRP in rupees', 'MRP रुपये में', '原价（印度卢比）')} inputMode="numeric" value={v.mrp} onChange={(e) => setVariant(i, 'mrp', e.target.value.replace(/\D/g, ''))} placeholder="MRP" />
                          <input {...mark(`v${i}.stock`)} aria-label={t('Stock', 'स्टॉक', '库存')} inputMode="numeric" readOnly={draft.delivery==='instant'} value={draft.delivery==='instant'?ready(v):v.stock} onChange={(e) => setVariant(i, 'stock', e.target.value.replace(/\D/g, ''))} placeholder={t('Stock', 'स्टॉक', '库存')} required />
                          <button
                            type="button"
                            className="svariants__x"
                            aria-label={t('Remove option', 'विकल्प हटाएँ', '删除选项')}
                            disabled={draft.variants.length === 1 || Boolean(v.id && sent === 'instant')}
                            onClick={() => set('variants', draft.variants.filter((_, j) => j !== i))}
                          >
                            <Icon name="x" size={16} />
                          </button>
                          <PriceEntry field={`v${i}.price`} value={v.price} change={price=>setVariant(i,'price',price)}/>
                          {note(`v${i}.label`)}
                          {note(`v${i}.price`)}
                          {note(`v${i}.mrp`)}
                          {note(`v${i}.stock`)}
                        </div>
                      ))}
                      <button type="button" className="btn btn--ghost btn--sm" onClick={addOption}>
                        <Icon name="plus" size={15} /> {t('Add option', 'विकल्प जोड़ें', '添加选项')}
                      </button>
                      <small>{t('MRP is the price before discount. Leave it empty if there is none.', 'MRP छूट से पहले की कीमत है। छूट न हो तो खाली छोड़ें।', '原价指折扣前价格，没有折扣可留空。')}</small>
                    </div>
                  </>
                )}
              </section>

              <section className="panel sform">
                <h2 className="ssub">{t('Delivery', 'डिलीवरी', '发货')}</h2>
                <div className="odelivery" role="radiogroup" aria-label={t('How you send it', 'आप कैसे भेजेंगे', '发货方式')}>
                  {(
                    [
                      ['instant', t('Right away', 'तुरंत', '立即发货'), t('Saved units are released automatically after payment confirmation', 'खरीदार को भुगतान के कुछ ही मिनट में मिल जाता है', '买家付款后几分钟内收到')],
                      ['manual', t('I send it myself', 'मैं खुद भेजूँगा', '我手动发货'), t('You send it within the time you say', 'आप बताए गए समय के अंदर भेजेंगे', '在你说的时间内发货')],
                    ] as const
                  ).map(([k, name, hint]) => (
                    <button key={k} type="button" role="radio" aria-checked={draft.delivery === k} className={'odelivery__opt' + (draft.delivery === k ? ' is-on' : '')} onClick={() => setDelivery(k)}>
                      <Icon name={k === 'instant' ? 'boltLine' : 'clock'} size={20} />
                      <b>{name}</b>
                      <small>{hint}</small>
                    </button>
                  ))}
                </div>
                {sent && sent !== draft.delivery && (
                  <small className="muted">
                    {draft.delivery === 'instant'
                      ? t('Stock now counts only the deliveries you save below, and any you saved earlier.', 'अब स्टॉक में सिर्फ़ वही गिने जाएँगे जो आप नीचे सेव करेंगे, और जो पहले सेव किए थे।', '库存现在只计算你在下方保存的内容，以及之前保存的内容。')
                      : t('Deliveries you already saved are kept, but no longer sent by themselves.', 'पहले सेव की गई डिलीवरी सुरक्षित रहेंगी, पर अपने आप नहीं भेजी जाएँगी।', '已保存的内容会保留，但不再自动发送。')}
                  </small>
                )}
                {draft.delivery==='instant'?draft.variants.map((v,i)=><StockBoxes key={v.id??i} name={v.label||'Standard'} entries={v.entries??['']} change={entries=>set('variants',draft.variants.map((r,j)=>i===j?{...r,entries}:r))}/>):(
                <div className="field">
                  <span>{t('How fast will you send it? (optional)', 'आप कितनी जल्दी भेजेंगे? (वैकल्पिक)', '多久能发货？（选填）')}</span>
                  <DeliveryTime value={draft.eta} onChange={(eta) => set('eta', eta)} />
                </div>)}
              </section>

              <Fold
                icon="sliders"
                title={t('More details (optional)', 'और जानकारी (वैकल्पिक)', '更多详情（选填）')}
                note={t('Where it works, redemption steps and other details.', 'कहाँ चलता है, रिडीम करने का तरीका और बाकी जानकारी।', '适用地区、兑换步骤等详情。')}
                open={more}
                onToggle={setMore}
              >
                <div className="ofields">
                  <div className="sgrid">
                    <label className="field">
                      <span>{t('Where does it work?', 'यह कहाँ चलता है?', '适用地区')}</span>
                      <Grow {...mark('region')} value={draft.region} onChange={(e) => set('region', e.target.value)} maxLength={500} rows={2} placeholder={t('e.g. Works worldwide, except China and Iran', 'जैसे चीन और ईरान को छोड़कर पूरी दुनिया में चलता है', '例如：全球可用，中国和伊朗除外')} />
                      {note('region')}
                    </label>
                    <label className="field">
                      <span>{t('Platform', 'प्लेटफ़ॉर्म', '平台')}</span>
                      <Grow oneLine {...mark('platform')} value={draft.platform} onChange={(e) => set('platform', e.target.value)} maxLength={200} placeholder="PC, PlayStation, Android…" />
                      {note('platform')}
                    </label>
                  </div>

                  <label className="field">
                    <span>{t('Highlights (one per line)', 'खास बातें (हर लाइन में एक)', '亮点（每行一条）')}</span>
                    <textarea {...mark('highlights')} value={draft.highlights} onChange={(e) => set('highlights', e.target.value)} rows={3} />
                    {note('highlights')}
                  </label>
                  <label className="field">
                    <span>{t('How to redeem (one step per line)', 'रिडीम कैसे करें (हर लाइन में एक कदम)', '兑换方法（每行一步）')}</span>
                    <textarea {...mark('redeem')} value={draft.redeem} onChange={(e) => set('redeem', e.target.value)} rows={4} />
                    {note('redeem')}
                  </label>
                  <label className="field">
                    <span>{t('Specifications (one “name: value” per line)', 'खूबियाँ (हर लाइन में “नाम: जानकारी”)', '规格（每行一条“名称: 值”）')}</span>
                    <textarea {...mark('specs')} value={draft.specs} onChange={(e) => set('specs', e.target.value)} rows={4} placeholder={t('Validity: 12 months\nType: Digital code', 'वैधता: 12 महीने\nप्रकार: डिजिटल कोड', '有效期: 12 个月\n类型: 数字兑换码')} />
                    {note('specs')}
                  </label>
                </div>
              </Fold>

              {product && (
                <Fold
                  icon="settings"
                  title={t('Product options', 'प्रोडक्ट के विकल्प', '商品操作')}
                  note={t('More options for this product', 'इस प्रोडक्ट के और विकल्प', '此商品的更多选项')}
                >
                  <div className="sactions sactions--start">
                    {status === 'active' && (
                      <a
                        className="btn btn--ghost"
                        href={`/p/${product.slug}`}
                        onClick={(e) => {
                          e.preventDefault()
                          void leave(`/p/${product.slug}`)
                        }}
                      >
                        <Icon name="arrowUpRight" /> {t('View on the shop', 'शॉप पर देखें', '在商城查看')}
                      </a>
                    )}
                    <button type="button" className="btn btn--ghost" disabled={disabled} onClick={copy}>
                      <Icon name="copy" /> {t('Make a copy', 'कॉपी बनाएँ', '复制一份')}
                    </button>
                      <button type="button" className="btn btn--danger" disabled={disabled} onClick={remove}>
                        <Icon name="trash" /> {t('Delete', 'मिटाएँ', '删除')}
                      </button>
                  </div>
                </Fold>
              )}
            </div>

            <aside className="oeditor__side">
              <div className="panel opreview">
                <span className="opreview__label">{t('Buyers will see', 'खरीदार देखेंगे', '买家看到的样子')}</span>
                <span className="opreview__stage" style={stageTint(draft.category)}>
                  <ProductImage image={draft.photos[0] ?? null} category={draft.category} seed={draft.brand || '?'} />
                </span>
                <small>
                  {draft.brand || t('Brand', 'ब्रांड', '品牌')} · {draft.category ? category(draft.category).short : t('Category', 'श्रेणी', '分类')}
                </small>
                <b>{draft.title || t('Your product title', 'आपके प्रोडक्ट का नाम', '商品标题')}</b>
                <span className="opreview__price tnum">
                  {prices.length ? (prices.length > 1 ? t('From ', '', '') : '') + money(Math.min(...prices)) + (prices.length > 1 ? t('', ' से', ' 起') : '') : '–'}
                </span>
                <span className="opreview__eta">
                  <Icon name={draft.delivery === 'instant' ? 'boltLine' : 'clock'} size={14} /> {deliveryText(draft, t)}
                </span>
              </div>
            </aside>

            <div className="oeditor__bar">
              <button type="button" className="btn btn--ghost" onClick={() => leave('/sell/products')} disabled={Boolean(busy)}>
                {t('Cancel', 'रद्द करें', '取消')}
              </button>
              <span className="oeditor__state">
                {product && (shelfOf(product) === 'review' ? <span className="status status--wait">{t('In review', 'जाँच में', '审核中')}</span> : <span className={`status ${labels[status][1]}`}>{labels[status][0]}</span>)}
                {dirty ? t('Unsaved changes', 'बदलाव सेव नहीं हुए', '有未保存的更改') : id ? t('All changes saved', 'सब सेव है', '已全部保存') : ''}
              </span>
              {status === 'active' ? (
                <>
                  <button type="button" className="btn btn--ghost" disabled={disabled} onClick={() => save('unpublish')}>
                    {busy === 'unpublish' ? saving : t('Take off sale', 'बिक्री से हटाएँ', '下架')}
                  </button>
                  <button type="submit" className="btn btn--primary" disabled={disabled}>
                    {busy === 'save' ? saving : t('Save changes', 'बदलाव सेव करें', '保存更改')}
                  </button>
                </>
              ) : status === 'hidden' ? (
                <button type="submit" className="btn btn--primary" disabled={disabled}>
                  {busy === 'draft' ? saving : t('Save changes', 'बदलाव सेव करें', '保存更改')}
                </button>
              ) : (
                <>
                  <button type="submit" className="btn btn--ghost" disabled={disabled}>
                    {busy === 'draft' ? saving : product && shelfOf(product) === 'review' ? t('Save changes', 'बदलाव सेव करें', '保存更改') : t('Save draft', 'ड्राफ़्ट सेव करें', '保存草稿')}
                  </button>
                  <button type="button" className="btn btn--primary" disabled={disabled} onClick={() => save('publish')}>
                    {busy === 'publish' ? saving : product?.reviewState==='pending'?'Update submission':product?.reviewState!=='approved'?'Submit for review':t('Put on sale', 'बिक्री पर लगाएँ', '上架')}
                  </button>
                </>
              )}
            </div>
          </form>
        )}
      </SellShell>
    </NeedStore>
  )
}

/* -------------------------------- Orders -------------------------------- */

function DeliverForm({ item, onDone }: { item: SellerOrderItem; onDone: () => void }) {
  const {sellerApi} = useSeller()
  const { t } = useLocale()
  const { toast } = useStore()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await sellerApi.deliver(item.id, note)
      toast({ title: t('Marked delivered', 'डिलीवर के रूप में दर्ज किया', '已标记为送达'), body: `${item.title} · ${item.code}`, tone: 'success' })
      onDone()
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="sdeliver" onSubmit={submit}>
      <label className="field">
        <span>{t('Code or handover details for the buyer', 'खरीदार के लिए कोड या प्रोडक्ट पाने की जानकारी', '发给买家的兑换码或交付说明')}</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} required maxLength={4000} />
        <small>{t('Only this buyer sees it, on their order page.', 'सिर्फ़ यही खरीदार इसे अपने ऑर्डर पेज पर देख पाएगा।', '仅该买家可在订单页面查看。')}</small>
      </label>
      {error ? <p className="form-error">{error}</p> : null}
      <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>
        {busy ? t('Saving…', 'सेव हो रहा है…', '正在保存…') : t('Mark delivered', 'डिलीवरी दर्ज करें', '标记为已送达')}
      </button>
    </form>
  )
}

/** Sold, but the seller doesn't have it, or not all of it: that much goes back to the buyer. */
function CantDeliver({ item, onDone }: { item: SellerOrderItem; onDone: () => void }) {
  const { sellerApi } = useSeller()
  const { t } = useLocale()
  const { toast } = useStore()
  const [open, setOpen] = useState(false)
  const [qty, setQty] = useState(String(item.qty))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const some = item.qty > 1 && item.escrow !== 'disputed'
  const n = some ? Number(qty) : item.qty
  if (!open)
    return (
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)}>
        {t('I can’t deliver this', 'यह डिलीवर नहीं हो पाएगा', '我无法交付')}
      </button>
    )
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const sure = await ask({
      title: t(`Refund ${n} of ${item.qty} to the buyer?`, `${item.qty} में से ${n} का पैसा खरीदार को लौटाएँ?`, `将 ${item.qty} 件中的 ${n} 件退款给买家？`),
      body: t('You aren’t paid for what is refunded. This can’t be undone.', 'लौटाए गए सामान का भुगतान आपको नहीं मिलेगा। इसे वापस नहीं बदला जा सकता।', '已退款的商品你不会收到货款，且无法撤销。'),
      confirm: t('Refund the buyer', 'खरीदार को लौटाएँ', '退款给买家'),
      cancel: t('Cancel', 'रद्द करें', '取消'),
      danger: true,
    })
    if (!sure) return
    setBusy(true)
    setError('')
    try {
      await sellerApi.refund(item.id, { qty: n, of: item.qty, reason })
      toast({ title: t('The buyer gets the money back', 'खरीदार को पैसा वापस मिलेगा', '款项将退还给买家'), body: t('Check the stock number of this product.', 'इस प्रोडक्ट का स्टॉक भी जाँच लें।', '请检查此商品的库存数量。'), tone: 'success' })
      setOpen(false)
      onDone()
    } catch (x) {
      setError((x as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="sdeliver" onSubmit={submit}>
      {some && (
        <label className="field">
          <span>{t(`How many of the ${item.qty} can’t you deliver?`, `${item.qty} में से कितने डिलीवर नहीं कर सकते?`, `${item.qty} 件中有几件无法交付？`)}</span>
          <input type="number" min={1} max={item.qty} value={qty} onChange={(e) => setQty(e.target.value)} required />
          <small>{t('You still deliver the rest.', 'बाकी आपको डिलीवर करने होंगे।', '其余仍需交付。')}</small>
        </label>
      )}
      <label className="field">
        <span>{t('Why? The buyer sees this.', 'क्यों? खरीदार को यह दिखेगा।', '原因（买家可见）')}</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={300} />
      </label>
      {error ? <p className="form-error">{error}</p> : null}
      <div className="oescrow">
        <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>
          {t('Refund the buyer', 'खरीदार को लौटाएँ', '退款给买家')}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => setOpen(false)}>
          {t('Cancel', 'रद्द करें', '取消')}
        </button>
      </div>
    </form>
  )
}

/** What the seller gets for one item, after their half of the fees, and where that money is. */
function SellerMoney({ item }: { item: SellerOrderItem }) {
  const { t, money } = useLocale()
  return (
    <div className="smoney">
      <span className={'mode-tag mode-tag--' + item.mode}>
        <Icon name={item.mode === 'escrow' ? 'shieldCheck' : 'alert'} size={14} />
        {item.mode === 'escrow' ? t('Escrow', 'एस्क्रो', '担保交易') : t('Direct buy', 'डायरेक्ट बाय', '直接购买')}
      </span>
      <span>
        {t('You get', 'आपको मिलेंगे', '你将收到')} <b className="tnum">{money(item.payout)}</b>
        {item.fee > 0 && <small className="tnum"> ({t(`after ${money(item.fee)} fee`, `${money(item.fee)} फ़ीस काटकर`, `已扣 ${money(item.fee)} 手续费`)})</small>}
      </span>
      {item.checkNote && (
        <p>
          <b>{t('Buyer wants checked:', 'खरीदार यह जँचवाना चाहते हैं:', '买家要求核对：')}</b> {item.checkNote}
        </p>
      )}
      <EscrowNote item={item} side="seller" />
      <PayoutNote transfer={item.transfer} />
    </div>
  )
}

export const SellOrders = scoped(SellOrdersPanel)
function SellOrdersPanel() {
  const {sellerApi} = useSeller()
  const { t, money, date } = useLocale()
  const status = useOrderStatus()
  const [items, setItems] = useState<SellerOrderItem[] | null>(null)
  const [error, setError] = useState('')
  const load = () =>
    sellerApi
      .orders()
      .then((r) => {
        setItems(r.items)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  const reconnects = useReconnects()
  useEffect(() => {
    load()
  }, [reconnects])
  usePoll(() => sellerApi.orders().then((r) => setItems(r.items), () => undefined), items !== null)

  const counts: Record<SellerBucket, number> = { deliver: 0, waiting: 0, completed: 0, disputed: 0, cancelled: 0 }
  for (const i of items ?? []) counts[sellerBucket(i)]++
  // most urgent first
  const [tab, setTab] = useStatusTab<SellerBucket>(['deliver', 'disputed', 'waiting', 'completed', 'cancelled'], items && counts)
  const shown = items?.filter((i) => sellerBucket(i) === tab) ?? []

  // [tab name, what it holds, what to say when it is empty], in the order shown
  const tabs: Record<SellerBucket, [string, string, string]> = {
    deliver: [
      t('To deliver', 'डिलीवरी बाकी है', '待发货'),
      t('Paid by the buyer. Deliver the oldest first.', 'खरीदार ने भुगतान कर दिया है। सबसे पुराने ऑर्डर पहले डिलीवर करें।', '买家已付款。请按下单先后发货。'),
      t('No deliveries pending.', 'कोई डिलीवरी बाकी नहीं है।', '暂无待发货订单。'),
    ],
    waiting: [
      t('Waiting for buyer', 'खरीदार का इंतज़ार', '等待买家'),
      t('Delivered. The money is held until the buyer confirms.', 'डिलीवर हो गया। खरीदार की पुष्टि तक पैसा रुका है।', '已发货。买家确认前款项暂由平台保管。'),
      t('Nothing is waiting for a buyer.', 'किसी खरीदार का इंतज़ार नहीं है।', '没有等待买家确认的订单。'),
    ],
    completed: [
      t('Completed', 'पूरे हुए', '已完成'),
      t('Finished deals.', 'पूरे हो चुके सौदे।', '已经完成的交易。'),
      t('No completed orders yet.', 'अभी कोई ऑर्डर पूरा नहीं हुआ है।', '还没有已完成的订单。'),
    ],
    disputed: [
      t('Disputes', 'विवाद', '争议'),
      t('The buyer reported a problem. An admin is checking it.', 'खरीदार ने समस्या बताई है। एडमिन जाँच कर रहे हैं।', '买家反馈了问题，管理员正在核查。'),
      t('No disputes.', 'कोई विवाद नहीं है।', '没有争议订单。'),
    ],
    cancelled: [
      t('Refunded', 'रिफ़ंड हुए', '已退款'),
      t('Cancelled, or the money went back to the buyer.', 'रद्द हुए, या पैसा खरीदार को लौटा दिया गया।', '已取消，或款项已退还买家。'),
      t('No refunds.', 'कोई रिफ़ंड नहीं है।', '没有退款订单。'),
    ],
  }

  return (
    <NeedStore evenSuspended>
      <SellShell title={t('Orders', 'ऑर्डर', '订单')} sub={t('Every paid order, sorted by where it stands.', 'भुगतान वाले सभी ऑर्डर, उनकी स्थिति के हिसाब से।', '所有已付款订单，按当前状态分类。')}>
        {error ? (
          <p className="form-error">{error}</p>
        ) : !items ? (
          <Loading />
        ) : (
          <>
            <StatusTabs label={t('Orders', 'ऑर्डर', '订单')} active={tab} onChange={setTab} tabs={(Object.keys(tabs) as SellerBucket[]).map((key) => ({ key, name: tabs[key][0], count: counts[key] }))} />
            {!items.length ? (
              <section className="panel page-empty">
                <Dashed name="receipt" />
                <h2>{t('No orders yet', 'अभी कोई ऑर्डर नहीं है', '暂无订单')}</h2>
                <p>{t('When a buyer pays for one of your products, the order shows up here.', 'भुगतान होते ही खरीदार का ऑर्डर यहाँ डिलीवरी के लिए दिखेगा।', '买家完成付款后，你就能在这里看到待发货的订单。')}</p>
              </section>
            ) : (
              <>
                <p className="ptabs__hint">{tabs[tab][1]}</p>
                {shown.length ? (
                  <div className="sorders">
                    {shown.map((it) => (
                      <section key={it.id} className="panel sorder">
                        <header>
                          <div>
                            <b>{it.title}</b> · {it.variantLabel} × {it.qty}
                          </div>
                          <span className="tnum">{money(it.price * it.qty)}</span>
                        </header>
                        <p className="sorder__meta">
                          {t('Order', 'ऑर्डर', '订单')} <span className="mono">{it.code}</span> · {t('Paid', 'भुगतान', '付款时间')} {it.paidAt ? date(it.paidAt, time) : ''}
                          {it.deliveredAt ? <> · {t('Delivered', 'डिलीवर हुआ', '送达时间')} {date(it.deliveredAt, time)}</> : null} · {t('Buyer', 'खरीदार', '买家')} {it.buyer}{' '}
                          {it.buyerUsername ? (
                            <Link className="sorder__buyer" to={`/u/${it.buyerUsername}`}>
                              @{it.buyerUsername}
                            </Link>
                          ) : null}{' '}
                          ({it.buyerEmail})
                        </p>
                        {it.status === 'cancelled' ? <span className={`status ${status.items.cancelled[1]}`}>{status.items.cancelled[0]}</span> : null}
                        <SellerMoney item={it} />
                        {/* also in a dispute, while nothing has been sent yet */}
                        {it.status === 'to_deliver' && tab !== 'cancelled' ? (
                          <>
                            <DeliverForm item={it} onDone={load} />
                            <CantDeliver key={it.qty} item={it} onDone={load} />
                          </>
                        ) : null}
                        <RateDeal item={it} side="buyer" onRated={(id, feedback) => setItems((all) => all && all.map((i) => (i.id === id ? { ...i, feedback } : i)))} />
                        <OrderChat id={it.id} />
                      </section>
                    ))}
                  </div>
                ) : (
                  <p className="sempty">{tabs[tab][2]}</p>
                )}
              </>
            )}
          </>
        )}
      </SellShell>
    </NeedStore>
  )
}
