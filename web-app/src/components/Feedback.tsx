import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { getFeedback, ordersApi } from '../api'
import type { FeedbackCount, FeedbackEntry, FeedbackSide, FeedbackTotals, ItemFeedback } from '../api/types'
import { useReconnects } from '../lib/connection'
import { num } from '../lib/format'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import Icon from './Icon'
import StatusTabs from './StatusTabs'
import './Feedback.css'

/** Rounded down, so one dislike never shows as 100%. */
export const percent = (c: FeedbackCount) => Math.floor((c.up * 100) / (c.up + c.down))

function Thumbs({ count }: { count: FeedbackCount }) {
  const { t } = useLocale()
  return (
    <span className="fb-thumbs tnum">
      <span className="is-up">
        <Icon name="thumbUp" size={16} title={t('Likes', 'पसंद', '好评')} /> {num(count.up)}
      </span>
      <span className="is-down">
        <Icon name="thumbDown" size={16} title={t('Dislikes', 'नापसंद', '差评')} /> {num(count.down)}
      </span>
    </span>
  )
}

/** One combined view of what others said, with each role below it. `own` adds how to get feedback, on my own profile. */
export function Impression({ totals, own }: { totals: FeedbackTotals; own?: boolean }) {
  const { t } = useLocale()
  const all = { up: totals.seller.up + totals.buyer.up, down: totals.seller.down + totals.buyer.down }
  const rated = all.up + all.down > 0
  const score = rated ? percent(all) : 0
  const word =
    score >= 95 ? t('Excellent', 'बहुत बढ़िया', '极好') : score >= 80 ? t('Good', 'अच्छा', '良好') : score >= 50 ? t('Mixed', 'मिला-जुला', '一般') : t('Poor', 'खराब', '较差')
  const rows: [string, FeedbackCount][] = [
    [t('As a seller', 'विक्रेता के रूप में', '作为卖家'), totals.seller],
    [t('As a buyer', 'खरीदार के रूप में', '作为买家'), totals.buyer],
  ]
  // on somebody else's page an empty card would only take up room
  if (!rated && !own)
    return (
      <section className="panel fb-impression is-empty">
        <h2>{t('Overall impression', 'कुल मिलाकर राय', '总体评价')}</h2>
        <p>{t('No feedback yet', 'अभी कोई फ़ीडबैक नहीं है', '暂无评价')}</p>
      </section>
    )
  return (
    <section className="panel fb-impression">
      <h2>{t('Overall impression', 'कुल मिलाकर राय', '总体评价')}</h2>
      {!rated ? (
        <div className="fb-empty">
          <Icon name="thumbUp" size={22} />
          <div>
            <b>{t('No feedback yet', 'अभी कोई फ़ीडबैक नहीं है', '暂无评价')}</b>
            <p>
              {t(
                'When an order finishes, the buyer and the seller can like or dislike each other. What people say about you shows here.',
                'ऑर्डर पूरा होने पर खरीदार और विक्रेता एक-दूसरे को पसंद या नापसंद कर सकते हैं। लोग आपके बारे में जो कहेंगे, वह यहाँ दिखेगा।',
                '订单完成后，买卖双方可以互相给好评或差评。别人对你的评价会显示在这里。',
              )}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div className="fb-score">
            <p className={score >= 80 ? 'is-up' : score < 50 ? 'is-down' : ''}>
              <b className="tnum">{t(`${score}% positive`, `${score}% पसंद`, `好评率 ${score}%`)}</b>
              <span>{word}</span>
            </p>
            <Thumbs count={all} />
          </div>
          <dl>
            {rows.map(([name, c]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  {c.up + c.down ? (
                    <>
                      <Thumbs count={c} />
                      <b className="tnum">{percent(c)}%</b>
                    </>
                  ) : (
                    <span>{t('None yet', 'अभी कोई नहीं', '暂无')}</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  )
}

function Entries({ username, side }: { username: string; side: FeedbackSide }) {
  const { t, date } = useLocale()
  const [list, setList] = useState<FeedbackEntry[] | null>(null)
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const reconnects = useReconnects()

  useEffect(() => {
    const ctrl = new AbortController()
    getFeedback(username, side, 1, ctrl.signal)
      .then((r) => {
        setList(r.feedback)
        setMore(r.more)
        setPage(1)
        setError('')
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setError(e.message)
      })
    return () => ctrl.abort()
  }, [username, side, reconnects])

  const next = async () => {
    setBusy(true)
    try {
      const r = await getFeedback(username, side, page + 1)
      // a new rating can push an older one onto the next page: show each once
      setList((old) => [...(old ?? []), ...r.feedback.filter((f) => !old?.some((o) => o.id === f.id))])
      setMore(r.more)
      setPage(page + 1)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {!list ? (
        error ? null : <div className="skel" style={{ height: 80, borderRadius: 10 }} />
      ) : !list.length ? (
        <p className="fb-none">
          {side === 'seller'
            ? t('No feedback as a seller yet.', 'विक्रेता के रूप में अभी कोई फ़ीडबैक नहीं है।', '暂无作为卖家的评价。')
            : t('No feedback as a buyer yet.', 'खरीदार के रूप में अभी कोई फ़ीडबैक नहीं है।', '暂无作为买家的评价。')}
        </p>
      ) : (
        <ul className="fb-entries">
          {list.map((f) => (
            <li key={f.id}>
              <span className={f.positive ? 'is-up' : 'is-down'}>
                <Icon name={f.positive ? 'thumbUp' : 'thumbDown'} size={18} title={f.positive ? t('Like', 'पसंद', '好评') : t('Dislike', 'नापसंद', '差评')} />
              </span>
              <div>
                <p className={f.body ? '' : 'fb-blank'}>{f.body || t('No comment', 'कोई टिप्पणी नहीं', '没有留言')}</p>
                <small>
                  {f.by ? <Link to={`/u/${f.by}`}>@{f.by}</Link> : t('Deleted user', 'हटाया गया यूज़र', '已注销用户')}
                  {f.title ? ` · ${f.title}` : ''} · {date(f.createdAt, { dateStyle: 'medium' })}
                </small>
              </div>
            </li>
          ))}
        </ul>
      )}
      {more && (
        <button type="button" className="btn btn--ghost btn--sm fb-more" disabled={busy} onClick={next}>
          {t('Show more', 'और देखें', '查看更多')}
        </button>
      )}
    </>
  )
}

/** Every rating a person got, one role at a time. */
export function FeedbackList({ username, totals }: { username: string; totals: FeedbackTotals }) {
  const { t } = useLocale()
  const seller = totals.seller.up + totals.seller.down
  const buyer = totals.buyer.up + totals.buyer.down
  const [side, setSide] = useState<FeedbackSide>(!seller && buyer ? 'buyer' : 'seller')
  // the impression above already says there is none
  if (!seller && !buyer) return null
  return (
    <section className="panel fb-list">
      <StatusTabs
        label={t('Feedback', 'फ़ीडबैक', '评价')}
        active={side}
        onChange={setSide}
        tabs={[
          { key: 'seller', name: t('As a seller', 'विक्रेता के रूप में', '作为卖家'), count: seller },
          { key: 'buyer', name: t('As a buyer', 'खरीदार के रूप में', '作为买家'), count: buyer },
        ]}
      />
      <Entries key={username + side} username={username} side={side} />
    </section>
  )
}

/** Like or dislike the other person on a finished deal. `side` is their role. */
export function RateDeal({ item, side, onRated }: { item: { id: string; feedback: ItemFeedback }; side: FeedbackSide; onRated: (id: string, f: ItemFeedback) => void }) {
  const { t } = useLocale()
  const { toast } = useStore()
  const [choice, setChoice] = useState<boolean | null>(null)
  const [body, setBody] = useState('')
  const [changing, setChanging] = useState(false)
  const [busy, setBusy] = useState(false)
  const { canRate, mine } = item.feedback
  if (!canRate) return null

  const close = () => {
    setChoice(null)
    setBody('')
    setChanging(false)
  }
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (choice === null) return
    setBusy(true)
    try {
      const r = await ordersApi.rate(item.id, { positive: choice, body: body.trim() })
      onRated(item.id, r.feedback)
      close()
      toast({ title: t('Feedback saved', 'फ़ीडबैक सेव हो गया', '评价已保存'), tone: 'success' })
    } catch (x) {
      toast({ title: (x as Error).message, tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  if (mine && !changing)
    return (
      <div className="fb-rate fb-rate--done">
        <span className={mine.positive ? 'is-up' : 'is-down'}>
          <Icon name={mine.positive ? 'thumbUp' : 'thumbDown'} size={18} />
        </span>
        <p>
          <b>
            {side === 'seller'
              ? mine.positive
                ? t('You liked this seller', 'आपने इस विक्रेता को पसंद किया', '你给了这位卖家好评')
                : t('You disliked this seller', 'आपने इस विक्रेता को नापसंद किया', '你给了这位卖家差评')
              : mine.positive
                ? t('You liked this buyer', 'आपने इस खरीदार को पसंद किया', '你给了这位买家好评')
                : t('You disliked this buyer', 'आपने इस खरीदार को नापसंद किया', '你给了这位买家差评')}
          </b>
          {mine.body && <span>{mine.body}</span>}
        </p>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => {
            setChoice(mine.positive)
            setBody(mine.body)
            setChanging(true)
          }}
        >
          {t('Change', 'बदलें', '修改')}
        </button>
      </div>
    )

  return (
    <form className="fb-rate" onSubmit={send}>
      <b>{side === 'seller' ? t('How was this seller?', 'यह विक्रेता कैसा था?', '这位卖家怎么样？') : t('How was this buyer?', 'यह खरीदार कैसा था?', '这位买家怎么样？')}</b>
      <div className="fb-buttons">
        {[true, false].map((up) => (
          <button key={String(up)} type="button" className={'btn btn--ghost btn--sm fb-choice ' + (up ? 'is-up' : 'is-down')} aria-pressed={choice === up} disabled={busy} onClick={() => setChoice(up)}>
            <Icon name={up ? 'thumbUp' : 'thumbDown'} />
            {up ? t('Like', 'पसंद', '好评') : t('Dislike', 'नापसंद', '差评')}
          </button>
        ))}
      </div>
      {choice !== null && (
        <>
          <label className="field">
            <span>{t('Add a few words (optional)', 'कुछ शब्द लिखें (वैकल्पिक)', '写几句话（选填）')}</span>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={500} />
          </label>
          <div className="fb-buttons">
            <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>
              {t('Send', 'भेजें', '发送')}
            </button>
            <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={close}>
              {t('Cancel', 'रद्द करें', '取消')}
            </button>
          </div>
        </>
      )}
    </form>
  )
}
