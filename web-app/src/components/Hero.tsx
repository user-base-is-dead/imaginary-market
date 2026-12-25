import { useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import type { HomeLayout } from '../api/types'
import { choiceKeys } from '../lib/choiceKeys'
import { useLocale, type Translate } from '../state/locale'
import { useStore } from '../state/store'
import Icon from './Icon'
import Photo from './Photo'
import './Hero.css'

interface Slide {
  image: string
  tone: 'dark' | 'light'
  campaign: string
  title: string
  body: string
  cta: [string, string]
}

// Search the marketplace by product name even when category names change.
const featuredSlides = (t: Translate): Slide[] => [
  {
    image: 'kiro',
    tone: 'dark',
    campaign: 'Kiro',
    title: 'Kiro',
    body: t(
      'Turn a feature idea into a plan, then build it with AI.',
      'नए फ़ीचर का प्लान बनाएँ और AI की मदद से कोड लिखें।',
      '把功能构想变成开发计划，再用 AI 编写代码。',
    ),
    cta: [t('Find Kiro plans', 'Kiro के प्लान देखें', '查找 Kiro 套餐'), '/search?q=Kiro&in=products'],
  },
  {
    image: 'claude',
    tone: 'light',
    campaign: 'Claude',
    title: 'Claude',
    body: t(
      'Shape rough notes into a clear first draft.',
      'अपने नोट्स से एक साफ़ और व्यवस्थित ड्राफ़्ट तैयार करें।',
      '把零散的笔记整理成清晰的初稿。',
    ),
    cta: [t('Find Claude plans', 'Claude के प्लान देखें', '查找 Claude 套餐'), '/search?q=Claude&in=products'],
  },
  {
    image: 'chatgpt',
    tone: 'light',
    campaign: 'ChatGPT',
    title: 'ChatGPT',
    body: t(
      'Explore ideas, analyze files and create images.',
      'नए आइडिया खोजें, फ़ाइलें समझें और तस्वीरें बनाएँ।',
      '探索创意、分析文件并生成图像。',
    ),
    cta: [t('Find ChatGPT plans', 'ChatGPT के प्लान देखें', '查找 ChatGPT 套餐'), '/search?q=ChatGPT&in=products'],
  },
  {
    image: 'sell',
    tone: 'dark',
    campaign: t('For sellers', 'विक्रेताओं के लिए', '卖家专区'),
    title: t('Run your store', 'अपना स्टोर चलाएँ', '管理您的店铺'),
    body: t(
      'Manage your products and orders from one dashboard.',
      'एक ही डैशबोर्ड से अपने प्रोडक्ट और ऑर्डर संभालें।',
      '在卖家中心统一管理商品和订单。',
    ),
    cta: [t('Open dashboard', 'डैशबोर्ड खोलें', '打开卖家中心'), '/sell'],
  },
]

/** One banner slide as the carousel draws it: the admin's own, or a built-in one. */
interface Shown {
  key: string
  src: string
  tone: 'dark' | 'light'
  label: string
  title: string
  body: string
  cta: string
  link: string
  /** admin slides fill the whole frame with this crop; built-in art sits on the right */
  crop: { x: number; y: number; zoom: number } | null
  builtIn?: string
}

/** With `merchant`, the built-in set ends with the slide about running a store; everyone else sees only things to buy. */
export function slidesFrom(layout: HomeLayout | null, t: Translate, merchant = false): Shown[] {
  if (layout?.slides) {
    return layout.slides
      .filter((s) => s.visible)
      .map((s) => ({
        key: s.id,
        src: s.image,
        tone: s.tone,
        label: s.title || s.cta || 'Slide',
        title: s.title,
        body: s.body,
        cta: s.cta,
        link: s.link,
        crop: { x: s.focusX, y: s.focusY, zoom: s.zoom },
      }))
  }
  return featuredSlides(t)
    .filter((s) => merchant || s.image !== 'sell')
    .map((s) => ({
    key: s.image,
    src: layout?.banners?.[s.image] ?? `/${s.image}.webp`,
    tone: s.tone,
    label: s.campaign,
    title: s.title,
    body: s.body,
    cta: s.cta[0],
    link: s.cta[1],
    crop: null,
    builtIn: s.image,
  }))
}

/** The picture inside a fixed frame, placed by its focus point and zoom. Shared with the admin's crop preview. */
export function SlideArt({ s, eager }: { s: Shown; eager?: boolean }) {
  if (!s.crop) return <Photo className="slide__art" sources={[s.src]} fetchPriority={eager ? 'high' : 'low'} />
  return (
    <Photo
      className="slide__fill"
      sources={[s.src]}
      fetchPriority={eager ? 'high' : 'low'}
      style={{
        objectPosition: `${s.crop.x}% ${s.crop.y}%`,
        transform: s.crop.zoom > 100 ? `scale(${s.crop.zoom / 100})` : undefined,
        transformOrigin: `${s.crop.x}% ${s.crop.y}%`,
      }}
    />
  )
}

export function Carousel({ layout }: { layout: HomeLayout | null }) {
  const { t } = useLocale()
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const merchant = useStore().me?.stores?.some((s) => s.status === 'approved') ?? false
  const slides = slidesFrom(layout, t, merchant)
  const count = slides.length
  const safe = count ? index % count : 0
  const current = slides[safe]
  const [warm, setWarm] = useState<string[]>([])
  useEffect(() => {
    if (!current || count < 2) return
    const upcoming = slides[(safe + 1) % count].src
    const id = window.setTimeout(() => setWarm((old) => (old.includes(upcoming) ? old : [...old, upcoming])), 3600)
    return () => window.clearTimeout(id)
  }, [safe, count, current?.src])

  // Moves on every 7 seconds, unless the pointer or keyboard focus is on it.
  useEffect(() => {
    if (count < 2 || paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = window.setInterval(() => setIndex((i) => (i + 1) % count), 7000)
    return () => window.clearInterval(id)
  }, [count, paused])

  if (!current) return null
  const select = (i: number) => setIndex((i + count) % count)

  return (
    <section
      className={`carousel carousel--${current.tone}`}
      style={{ '--banner-h': `${layout?.bannerHeight ?? 340}px` } as CSSProperties}
      aria-roledescription={t('carousel', 'स्लाइड शो', '轮播图')}
      aria-label={t('Featured', 'चुनिंदा श्रेणियाँ', '精选推荐')}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="carousel__slides" aria-live={paused ? 'polite' : 'off'}>
        {slides.map((s, i) => (
          <div
            data-slide={i}
            key={s.key}
            className={`slide slide--${s.builtIn ?? 'custom'} slide--tone-${s.tone}${s.builtIn && s.builtIn !== 'sell' ? ' slide--plan' : ''}${i === safe ? ' is-active' : ''}`}
            role="group"
            aria-roledescription={t('slide', 'स्लाइड', '幻灯片')}
            aria-label={t(`${i + 1} of ${count}`, `${count} में से ${i + 1}`, `第 ${i + 1} 张，共 ${count} 张`)}
            inert={i !== safe}
          >
            {(i === safe || warm.includes(s.src) || i === 0) && <SlideArt s={s} eager={i === safe} />}
            {(s.title || s.body || s.cta) && (
              <div className="slide__copy">
                {s.title && <h2 className="slide__title">{s.title}</h2>}
                {s.body && <p className="slide__body">{s.body}</p>}
                {s.cta && (
                  <div className="slide__cta">
                    <Link to={s.link} className="btn slide__btn">
                      {s.cta} <Icon name="arrowRight" size={17} />
                    </Link>
                  </div>
                )}
              </div>
            )}
            {/* a banner with no words is one big link */}
            {!s.cta && s.link && <Link to={s.link} className="slide__hit" aria-label={s.label} />}
          </div>
        ))}
      </div>

      {count > 1 && (
        <div className="carousel__controls">
          <div
            className="carousel__dots"
            role="radiogroup"
            aria-label={t('Choose slide', 'स्लाइड चुनें', '选择幻灯片')}
            onKeyDown={choiceKeys}
          >
            {slides.map((s, i) => (
              <button
                key={s.key}
                type="button"
                role="radio"
                aria-checked={i === safe}
                tabIndex={i === safe ? 0 : -1}
                aria-label={s.label}
                className="carousel__dot"
                onClick={() => select(i)}
              />
            ))}
          </div>
          <div className="carousel__nav">
            <button type="button" onClick={() => select(safe - 1)} aria-label={t('Previous slide', 'पिछली स्लाइड', '上一张')}>
              <Icon name="chevronLeft" size={18} strokeWidth={2} />
            </button>
            <button type="button" onClick={() => select(safe + 1)} aria-label={t('Next slide', 'अगली स्लाइड', '下一张')}>
              <Icon name="chevronRight" size={18} strokeWidth={2} />
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
export default function Hero({ layout }: { layout: HomeLayout | null }) {
  return (
    <div className="hero">
      <Carousel layout={layout} />
    </div>
  )
}
