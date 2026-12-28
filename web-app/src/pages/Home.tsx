import Loading from '../components/Loading'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useShopLayout } from '../components/ShopLayout'
import { getHome } from '../api'
import { SECTION_IDS, type HomeData, type HomeLayout, type Product, type SectionId } from '../api/types'
import { useCategories } from '../lib/categories'
import { useLocale } from '../state/locale'
import { useTitle } from '../lib/useTitle'
import { RetryButton } from '../components/Connection'
import { useReconnects } from '../lib/connection'
import Dashed from '../components/art/Dashed'
import Hero from '../components/Hero'
import Icon from '../components/Icon'
import ProductCard from '../components/ProductCard'
import ProductImage, { stageTint } from '../components/ProductImage'
import Rail from '../components/Rail'
import { useStore } from '../state/store'
import './Home.css'

function BudgetTiles({ budgets }: { budgets: HomeData['budgets'] }) {
  const { t, money, language } = useLocale()
  if (!budgets.some((b) => b.count > 0)) return null
  const heading = t('Shop by budget', 'बजट के हिसाब से खरीदें', '按预算选购')
  return (
    <section className="budget" aria-label={heading}>
      <h2>
        <Icon name="tag" size={20} /> {heading}
      </h2>
      {budgets.map(({ max, count }) => {
        const price = money(max)
        const total = count.toLocaleString(language)
        return (
          <Link key={max} to={`/search?max=${max}&sort=popular`} className="budget__tile">
            <span className="budget__value">{t(`Up to ${price}`, `${price} तक`, `${price} 以内`)}</span>
            <span className="budget__count">
              {t(`${total} ${count === 1 ? 'product' : 'products'}`, `${total} प्रोडक्ट`, `${total} 件商品`)}
            </span>
            <Icon name="arrowUpRight" size={17} />
          </Link>
        )
      })}
    </section>
  )
}

function MiniTile({ p }: { p: Product }) {
  const { t, money } = useLocale()
  if (!p.variants.length) return null
  const from = Math.min(...p.variants.map((v) => v.price))
  return (
    <Link to={`/p/${p.slug}`} className="mini" data-item={p.id}>
      <span className="mini__stage" style={stageTint(p.category)}>
        <ProductImage image={p.image} category={p.category} seed={p.brand} />
      </span>
      <span className="mini__name">{p.brand}</span>
      <span className="mini__from">
        {t('from ', '', '')}
        <b className="tnum">{money(from)}</b>
        {t('', ' से', ' 起')}
      </span>
    </Link>
  )
}

function TopupGrid({ list }: { list: Product[] }) {
  const { t } = useLocale()
  if (!list.length) return null
  return (
    <section className="block">
      <header className="block__head">
        <div>
          <h2 className="block__title">{t('Top up your game', 'अपने गेम में टॉप-अप करें', '游戏充值')}</h2>
          <p className="block__sub">
            {t(
              'Enter your Player ID on the product page and the seller sends the credits to it.',
              'प्रोडक्ट पेज पर अपनी प्लेयर आईडी डालें। विक्रेता उसी आईडी पर क्रेडिट भेजेगा।',
              '在商品页输入玩家 ID，卖家会为该账号充值。',
            )}
          </p>
        </div>
        <Link to={`/c/${list[0].category}`} className="block__all">
          {t('View all', 'सभी देखें', '查看全部')} <Icon name="chevronRight" size={16} />
        </Link>
      </header>
      <div className="mini-grid">
        {list.slice(0, 12).map((p) => (
          <MiniTile key={p.id} p={p} />
        ))}
      </div>
    </section>
  )
}

/** Nothing is on sale yet. What to do about it depends on who is looking. */
function EmptyStore() {
  const { me } = useStore()
  const { t } = useLocale()
  const status = me?.store?.status
  const categories = useCategories()
  // Nothing can be published before the shop has a category, so a store owner is told that first.
  if (status === 'approved' && !categories.length) {
    const admin = me?.user?.role === 'admin'
    return (
      <section className="home-empty panel">
        <h2>{t('No products yet', 'अभी कोई प्रोडक्ट नहीं है', '还没有商品')}</h2>
        <p>
          {admin
            ? t('The shop has no categories. Create one first, then you can publish products.', 'दुकान में कोई श्रेणी नहीं है। पहले एक श्रेणी बनाएँ, फिर प्रोडक्ट प्रकाशित कर सकेंगे।', '商城还没有分类。请先创建分类，然后即可发布商品。')
            : t('The shop has no categories yet. You can publish products once an admin adds one.', 'दुकान में अभी कोई श्रेणी नहीं है। एडमिन के जोड़ते ही आप प्रोडक्ट प्रकाशित कर सकेंगे।', '商城还没有分类。管理员添加后即可发布商品。')}
        </p>
        {/* the admin panel is a separate app, so this is a full page load */}
        {admin && (
          <a href="/admin/categories" className="btn btn--primary btn--lg">
            {t('Create a category', 'श्रेणी बनाएँ', '创建分类')}
          </a>
        )}
      </section>
    )
  }
  const [title, body, action, to] =
    status === 'approved'
      ? [
          t('No products yet', 'अभी कोई प्रोडक्ट नहीं है', '还没有商品'),
          t(
            'Your store is open. Publish your first product and it will show here.',
            'आपका स्टोर खुला है। पहला प्रोडक्ट प्रकाशित करें, वह यहाँ दिखेगा।',
            '您的店铺已开通。发布第一件商品后，它会显示在这里。',
          ),
          t('Publish your first product', 'पहला प्रोडक्ट प्रकाशित करें', '发布第一件商品'),
          '/sell/products/new',
        ]
      : status === 'pending'
        ? [
            t('No products yet', 'अभी कोई प्रोडक्ट नहीं है', '还没有商品'),
            t(
              'Your store application is being reviewed. You can publish products once it is approved.',
              'आपके स्टोर के आवेदन की समीक्षा हो रही है। मंज़ूरी के बाद आप प्रोडक्ट प्रकाशित कर सकेंगे।',
              '您的开店申请正在审核，通过后即可发布商品。',
            ),
            t('View application', 'आवेदन देखें', '查看申请'),
            '/sell',
          ]
        : [
            t('Nothing on sale yet', 'अभी बिक्री पर कुछ नहीं है', '暂无在售商品'),
            t(
              'Products will show here as soon as sellers publish them. Have something to sell? Open a store.',
              'विक्रेताओं के प्रोडक्ट आते ही यहाँ दिखेंगे। कुछ बेचना है? अपना स्टोर खोलें।',
              '卖家发布商品后会显示在这里。想卖东西？欢迎开店。',
            ),
            t('Start selling', 'बेचना शुरू करें', '开始销售'),
            '/sell',
          ]
  return (
    <section className="home-empty panel has-art">
      <Dashed name="shop" />
      <h2>{title}</h2>
      <p>{body}</p>
      <Link to={to} className="btn btn--primary btn--lg">
        <Icon name="store" size={18} />
        {action}
      </Link>
    </section>
  )
}

/** The last feed, so coming back to the home page shows it at once while a fresh one loads. */
let lastHome: HomeData | null = null

export default function Home() {
  useTitle()
  const [data, setData] = useState<HomeData | null>(lastHome)
  const layout = useShopLayout()
  const [error, setError] = useState('')
  const reconnects = useReconnects()

  useEffect(() => {
    const ctrl = new AbortController()
    getHome(ctrl.signal)
      .then((d) => {
        lastHome = d
        setData(d)
        setError('')
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setError(e.message)
      })
    return () => ctrl.abort()
  }, [reconnects])

  return (
    <HomeCanvas layout={layout} data={data} error={data ? '' : error} />
  )
}

export function HomeCanvas({ layout, data, error = '' }: { layout: HomeLayout | null; data: HomeData | null; error?: string }) {
  const { t } = useLocale()
  const categories = useCategories()
  const size = layout?.shelfSize ?? 14
  const cards = (list: Product[]) => list.slice(0, size).map((p) => <ProductCard key={p.id} product={p} />)
  const order: { id: SectionId; visible: boolean; title: string }[] =
    layout?.sections ?? SECTION_IDS.map((id) => ({ id, visible: true, title: '' }))
  const named = (s: { title: string }, fallback: string) => s.title.trim() || fallback

  const section = (s: (typeof order)[number]) => {
    if (!s.visible) return null
    if (s.id === 'hero') return <Hero key="hero" layout={layout} />
    if (!data || !data.newest.length) return null
    switch (s.id) {
      case 'following':
        return data.following.length ? (
          <Rail
            key="following"
            title={named(s, t('From stores you follow', 'आपके फ़ॉलो किए स्टोर से', '来自你关注的店铺'))}
            sub={t('New from the stores you follow', 'आपके फ़ॉलो किए स्टोर के नए प्रोडक्ट', '你关注的店铺的最新商品')}
            to="/following"
          >
            {cards(data.following)}
          </Rail>
        ) : null
      case 'popular':
        return data.popular.length ? (
          <Rail
            key="popular"
            title={named(s, t('Most purchased', 'सबसे ज़्यादा ख़रीदे गए', '热销商品'))}
            sub={t('What buyers order most', 'खरीदार सबसे ज़्यादा यही ऑर्डर करते हैं', '买家下单最多的商品')}
            to="/popular"
          >
            {cards(data.popular)}
          </Rail>
        ) : null
      case 'deals':
        return data.deals.length ? (
          <Rail
            key="deals"
            title={named(s, t('Top offers', 'बेहतरीन ऑफ़र', '精选优惠'))}
            sub={t(
              'The biggest discounts sellers are offering right now',
              'अभी सबसे ज़्यादा छूट वाले प्रोडक्ट',
              '当前折扣力度最大的商品',
            )}
            to="/deals"
          >
            {cards(data.deals)}
          </Rail>
        ) : null
      case 'budgets':
        return <BudgetTiles key="budgets" budgets={data.budgets} />
      case 'topups':
        return <TopupGrid key="topups" list={data.topups} />
      case 'categories':
        // One shelf per category the admin created, in their order.
        return categories.map((c) =>
          data.categories[c.id]?.length ? (
            <Rail key={`c-${c.id}`} title={c.name} sub={c.blurb} to={`/c/${c.id}`}>
              {cards(data.categories[c.id])}
            </Rail>
          ) : null,
        )
      case 'newest':
        return (
          <section key="newest" className="reco">
            <header className="reco__head">
              <h2 className="block__title">{named(s, t('Newest products', 'नए प्रोडक्ट', '最新上架'))}</h2>
              <p className="block__sub">
                {t('Recently published by sellers.', 'विक्रेताओं ने हाल ही में ये प्रोडक्ट जोड़े हैं।', '卖家最近发布的商品。')}
              </p>
            </header>
            <div className="pgrid">
              <div className="pgrid__inner">
                {data.newest.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
            </div>
          </section>
        )
    }
  }

  return (
    <>
      <main id="main" className="container home">
        <h1 className="sr-only">
          {t('imaginary digital marketplace', 'imaginary डिजिटल मार्केटप्लेस', 'imaginary 数字商品市场')}
        </h1>
        {order.map((s) => (
          <div key={s.id} data-area={s.id} style={{ display: 'contents' }}>
            {section(s)}
          </div>
        ))}
        {error ? (
          <section className="home-empty panel" role="alert">
            <h2>{t('Couldn’t load products', 'प्रोडक्ट लोड नहीं हो सके', '商品加载失败')}</h2>
            <p>{error}</p>
            <RetryButton />
          </section>
        ) : !data ? (
          <Loading kind="cards" />
        ) : !data.newest.length ? (
          <EmptyStore />
        ) : null}
      </main>
    </>
  )
}
