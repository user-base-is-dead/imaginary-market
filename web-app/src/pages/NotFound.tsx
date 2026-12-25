import { Link } from 'react-router'
import { useLocale } from '../state/locale'
import { useTitle } from '../lib/useTitle'
import { Mark } from '../components/Brand'
import Icon from '../components/Icon'

export default function NotFound() {
  const { t } = useLocale()
  useTitle(t('Page not found', 'पेज नहीं मिला', '找不到页面'))
  return (
    <main id="main" className="container nf">
      <section className="nf__card">
        <div className="nf__mark">
          <span className="nf__digit">4</span>
          <Mark size={84} />
          <span className="nf__digit">4</span>
        </div>
        <h1>{t('This page is more imaginary than our products.', 'यह पेज नहीं मिला।', '找不到此页面。')}</h1>
        <p>{t('The link may be broken, or the product sold out and was taken down.', 'लिंक गलत हो सकता है या प्रोडक्ट बिक जाने पर उसे हटा दिया गया है।', '链接可能已失效，或商品已售罄下架。')}</p>
        <div className="nf__actions">
          <Link to="/" className="btn btn--primary btn--lg">
            <Icon name="home" size={18} /> {t('Back to home', 'होम पर जाएँ', '返回首页')}
          </Link>
          <Link to="/deals" className="btn btn--ghost btn--lg">
            {t('Today’s offers', 'आज के ऑफ़र', '今日优惠')}
          </Link>
        </div>
      </section>
    </main>
  )
}
