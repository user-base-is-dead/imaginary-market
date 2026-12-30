import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import type { CategoryRequest, CategoryRequestInput } from '../api/types'
import CategoryIcon from '../components/art/CategoryIcon'
import { ask } from '../components/confirm'
import { openSupport, supportMoved } from '../components/SupportChat'
import { usePoll } from '../lib/usePoll'
import Icon from '../components/Icon'
import { useCategories } from '../lib/categories'
import { useReconnects } from '../lib/connection'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { NeedStore, scoped, SellShell, useSeller } from './Sell'
import './SellCategories.css'

/*
 * Sellers use the shop's categories and can't make their own. Here they see
 * them all, ask for a missing one and follow what the admin answered.
 */
const EMPTY: CategoryRequestInput = { name: '', reason: '', sells: '', process: '', links: '' }
const MIN = { reason: 40, sells: 30, process: 30 } as const

export default scoped(Panel)

function Panel() {
  const { t, category } = useLocale()
  const { sellerApi, link } = useSeller()
  const cats = useCategories()
  const [params, setParams] = useSearchParams()
  const [requests, setRequests] = useState<CategoryRequest[] | null>(null)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<CategoryRequestInput>(EMPTY)
  const form = useRef<HTMLElement>(null)
  const reconnects = useReconnects()
  const open = params.get('new') === '1'

  const show = (on: boolean, from: CategoryRequestInput = EMPTY) => {
    setDraft(from)
    setParams(
      (old) => {
        const n = new URLSearchParams(old)
        if (on) n.set('new', '1')
        else n.delete('new')
        return n
      },
      { replace: true },
    )
  }
  useEffect(() => {
    const el = form.current
    if (open && el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' })
  }, [open])
  useEffect(() => {
    sellerApi.categoryRequests().then(
      (r) => {
        setRequests(r.requests)
        setError('')
      },
      (e: Error) => setError(e.message),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reconnects])
  // An admin's answer shows by itself.
  usePoll(() => sellerApi.categoryRequests().then((r) => setRequests(r.requests), () => undefined), Boolean(requests?.length))

  return (
    <NeedStore>
      <SellShell
        title={t('Categories', 'श्रेणियाँ', '分类')}
        sub={t('Every product goes in one of these. An admin adds new ones.', 'हर प्रोडक्ट इन्हीं में से एक में जाता है। नई श्रेणी एडमिन जोड़ते हैं।', '每个商品都要归入以下分类之一，新分类由管理员添加。')}
        action={
          !open && (
            <button type="button" className="btn btn--primary" onClick={() => show(true)}>
              <Icon name="plus" /> {t('Ask for a new category', 'नई श्रेणी माँगें', '申请新分类')}
            </button>
          )
        }
      >
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {open && (
          <section ref={form} className="panel sform creq-form">
            <RequestForm
              key={draft.name}
              initial={draft}
              onCancel={() => show(false)}
              onSent={(r) => {
                setRequests(r)
                show(false)
              }}
            />
          </section>
        )}

        {requests && requests.length > 0 && (
          <section className="panel sform">
            <h2 className="ssub">{t('Your requests', 'आपके आवेदन', '你的申请')}</h2>
            <ul className="creqs">
              {requests.map((r) => (
                <Request key={r.id} r={r} onChange={setRequests} onRetry={() => show(true, { name: r.name, reason: r.reason, sells: r.sells, process: r.process, links: r.links })} />
              ))}
            </ul>
          </section>
        )}

        <section className="panel sform">
          <h2 className="ssub">{t('Categories you can use now', 'जो श्रेणियाँ आप अभी इस्तेमाल कर सकते हैं', '现在可用的分类')}</h2>
          {cats.length ? (
            <ul className="ccats">
              {cats.map((c) => (
                <li key={c.id}>
                  <Link to={link('/sell/products/new?category=' + encodeURIComponent(c.id))} style={{ ['--tint' as string]: c.tint }}>
                    <span className="ocat__icon">
                      <CategoryIcon id={c.id} size={32} />
                    </span>
                    <span>
                      <b>{category(c.id).name}</b>
                      <small>{c.blurb}</small>
                    </span>
                    <Icon name="plus" size={18} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t('No categories yet. Ask for the first one.', 'अभी कोई श्रेणी नहीं है। पहली श्रेणी माँगें।', '暂无分类，来申请第一个吧。')}</p>
          )}
        </section>
      </SellShell>
    </NeedStore>
  )
}

function Request({ r, onChange, onRetry }: { r: CategoryRequest; onChange: (r: CategoryRequest[]) => void; onRetry: () => void }) {
  const { t, date } = useLocale()
  const { toast } = useStore()
  const { sellerApi, link } = useSeller()
  const status = {
    pending: [t('Under review', 'जाँच जारी है', '审核中'), 'status--wait'],
    approved: [t('Approved', 'मंज़ूर', '已通过'), 'status--good'],
    declined: [t('Declined', 'अस्वीकृत', '未通过'), 'status--bad'],
  }[r.status]
  const withdraw = async () => {
    if (!(await ask({ title: t('Withdraw this request?', 'यह आवेदन वापस लें?', '撤回此申请？'), confirm: t('Withdraw', 'वापस लें', '撤回'), cancel: t('Keep it', 'रहने दें', '保留'), danger: true }))) return
    try {
      onChange((await sellerApi.withdrawCategory(r.id)).requests)
      supportMoved()
    } catch (e) {
      toast({ title: (e as Error).message, tone: 'error' })
    }
  }
  return (
    <li>
      <div className="creqs__top">
        <b>{r.name}</b>
        <span className={'status ' + status[1]}>{status[0]}</span>
        <time>{date(r.reviewedAt ?? r.createdAt, { day: 'numeric', month: 'short' })}</time>
      </div>
      {r.status === 'declined' && r.note ? (
        <p className="creqs__note">
          <b>{t('Reason:', 'कारण:', '原因：')}</b> {r.note}
        </p>
      ) : (
        <p className="creqs__text">{r.status === 'approved' ? t('It’s open to everyone now. You can add products in it.', 'यह अब सबके लिए खुली है। आप इसमें प्रोडक्ट जोड़ सकते हैं।', '该分类已对所有人开放，你可以在其中添加商品。') : r.reason}</p>
      )}
      <div className="creqs__do">
        {r.threadId && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => openSupport(r.threadId!)}>
            <Icon name="chat" size={16} /> {t('Chat', 'चैट', '会话')}
          </button>
        )}
        {r.status === 'approved' && r.categoryId && (
          <Link className="btn btn--ghost btn--sm" to={link('/sell/products/new?category=' + encodeURIComponent(r.categoryId))}>
            {t('Add product', 'प्रोडक्ट जोड़ें', '添加商品')}
          </Link>
        )}
        {r.status === 'declined' && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onRetry}>
            {t('Change and send again', 'बदलकर फिर भेजें', '修改后重新提交')}
          </button>
        )}
        {r.status === 'pending' && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={withdraw}>
            {t('Withdraw', 'वापस लें', '撤回')}
          </button>
        )}
      </div>
    </li>
  )
}

function RequestForm({ initial, onSent, onCancel }: { initial: CategoryRequestInput; onSent: (r: CategoryRequest[]) => void; onCancel: () => void }) {
  const { t } = useLocale()
  const { toast } = useStore()
  const { sellerApi } = useSeller()
  const [d, setD] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k: keyof CategoryRequestInput) => (e: { target: { value: string } }) => setD((old) => ({ ...old, [k]: e.target.value }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { requests } = await sellerApi.requestCategory(d)
      toast({ title: t('Request sent to the admin', 'आवेदन एडमिन को भेजा गया', '申请已提交给管理员'), body: d.name, tone: 'success' })
      supportMoved()
      onSent(requests)
    } catch (x) {
      setError((x as Error).message)
      setBusy(false)
    }
  }
  const count = (k: keyof typeof MIN) => {
    const n = d[k].trim().length
    return (
      <small className={n >= MIN[k] ? 'is-enough' : ''}>
        {n >= MIN[k]
          ? t('Good. More detail helps.', 'ठीक है। और जानकारी से मदद मिलती है।', '可以了，越详细越好。')
          : t(`At least ${MIN[k]} characters, ${MIN[k] - n} to go`, `कम से कम ${MIN[k]} अक्षर, ${MIN[k] - n} और`, `至少 ${MIN[k]} 个字符，还差 ${MIN[k] - n} 个`)}
      </small>
    )
  }

  return (
    <form onSubmit={submit} className="creq-form__in">
      <div>
        <h2 className="ssub">{t('Ask for a new category', 'नई श्रेणी माँगें', '申请新分类')}</h2>
        <p className="muted">
          {t(
            'Describe everything here, from A to Z. The admin decides from what you write, and a clear answer gets approved faster. Once approved, every seller can use the category.',
            'यहाँ सब कुछ A से Z तक बताएँ। एडमिन आपके लिखे से ही फ़ैसला करते हैं, साफ़ जानकारी से मंज़ूरी जल्दी मिलती है। मंज़ूरी के बाद हर विक्रेता यह श्रेणी इस्तेमाल कर सकता है।',
            '请在此完整说明。管理员会根据你填写的内容决定，说明越清楚审核越快。通过后所有卖家都可使用该分类。',
          )}
        </p>
      </div>
      <label className="field sform__narrow">
        <span>{t('Category name', 'श्रेणी का नाम', '分类名称')}</span>
        <input value={d.name} onChange={set('name')} required minLength={2} maxLength={40} autoFocus placeholder={t('e.g. Discord services', 'जैसे Discord सेवाएँ', '例如 Discord 服务')} />
      </label>
      <label className="field">
        <span>{t('Why do you want this category?', 'आपको यह श्रेणी क्यों चाहिए?', '为什么需要这个分类？')}</span>
        <textarea value={d.reason} onChange={set('reason')} required minLength={MIN.reason} maxLength={2000} rows={4} placeholder={t('Why the existing categories don’t fit, and who would buy from it', 'मौजूदा श्रेणियाँ क्यों ठीक नहीं हैं, और इससे कौन खरीदेगा', '现有分类为何不合适，谁会购买')} />
        {count('reason')}
      </label>
      <label className="field">
        <span>{t('What will you sell in it?', 'इसमें आप क्या बेचेंगे?', '你会在其中出售什么？')}</span>
        <textarea value={d.sells} onChange={set('sells')} required minLength={MIN.sells} maxLength={2000} rows={3} placeholder={t('Products, brands or games, and rough prices', 'प्रोडक्ट, ब्रांड या गेम, और लगभग कीमत', '商品、品牌或游戏，以及大致价格')} />
        {count('sells')}
      </label>
      <label className="field">
        <span>{t('Where does it come from, and how do you deliver it?', 'यह कहाँ से आता है, और आप कैसे डिलीवर करेंगे?', '货源来自哪里，如何交付？')}</span>
        <textarea value={d.process} onChange={set('process')} required minLength={MIN.process} maxLength={2000} rows={3} placeholder={t('Your source, the delivery steps, and what you do if something goes wrong', 'आपका स्रोत, डिलीवरी के चरण, और गड़बड़ होने पर आप क्या करेंगे', '你的货源、交付步骤，以及出现问题时如何处理')} />
        {count('process')}
      </label>
      <label className="field">
        <span>{t('Links that help (optional)', 'मददगार लिंक (वैकल्पिक)', '相关链接（选填）')}</span>
        <input value={d.links} onChange={set('links')} maxLength={500} placeholder={t('Your page elsewhere, or an example', 'कहीं और आपका पेज, या कोई उदाहरण', '你在其他平台的页面或示例')} />
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="sform__actions">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? t('Sending…', 'भेजा जा रहा है…', '正在提交…') : t('Send to admin', 'एडमिन को भेजें', '提交给管理员')}
        </button>
        <button type="button" className="btn btn--ghost" disabled={busy} onClick={onCancel}>
          {t('Cancel', 'रद्द करें', '取消')}
        </button>
      </div>
    </form>
  )
}
