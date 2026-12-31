import { useState } from 'react'
import { Link } from 'react-router'
import CategoryIcon, { type RailId } from '../components/art/CategoryIcon'
import { RetryButton } from '../components/Connection'
import { categoriesLoaded, useCategories } from '../lib/categories'
import { useTitle } from '../lib/useTitle'
import { useLocale } from '../state/locale'

/** Every category on one page, with a filter: the footer and header link here, however many there are. */
export default function Categories() {
  const { t, category } = useLocale()
  const list = useCategories()
  const [q, setQ] = useState('')
  const title = t('All categories', 'सभी श्रेणियाँ', '全部分类')
  useTitle(title)
  const needle = q.trim().toLowerCase()
  const shown = needle ? list.filter((c) => `${c.name} ${category(c.id).name} ${c.blurb}`.toLowerCase().includes(needle)) : list

  return (
      <main id="main" className="container page">
        <header className="page__head">
          <div>
            <h1>{title}</h1>
            <p>{t(`${list.length} ${list.length === 1 ? 'category' : 'categories'}`, `${list.length} श्रेणियाँ`, `共 ${list.length} 个分类`)}</p>
          </div>
          <input
            className="catmenu__filter"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Find a category', 'श्रेणी खोजें', '查找分类')}
            aria-label={t('Find a category', 'श्रेणी खोजें', '查找分类')}
          />
        </header>
        {shown.length > 0 && <ul className="catmenu__grid panel" style={{ padding: 12 }}>
          {shown.map((c) => (
            <li key={c.id}>
              <Link to={`/c/${c.id}`} className="catmenu__item">
                <span className="catmenu__icon">
                  <CategoryIcon id={c.id as RailId} size={36} />
                </span>
                <span style={{ minWidth: 0 }}>
                  <b>{category(c.id).name}</b>
                  {c.blurb && <small>{category(c.id).blurb}</small>}
                </span>
              </Link>
            </li>
          ))}
        </ul>}
        {!shown.length && (
          <section className="panel page-empty">
            {list.length ? (
              <h2>{t('No category matches.', 'कोई श्रेणी नहीं मिली।', '没有匹配的分类。')}</h2>
            ) : categoriesLoaded() ? (
              <>
                <h2>{t('No categories yet', 'अभी कोई श्रेणी नहीं है', '暂无分类')}</h2>
                <p>{t('Categories will appear here once they are added.', 'श्रेणियाँ जुड़ते ही यहाँ दिखेंगी।', '添加分类后会显示在这里。')}</p>
              </>
            ) : (
              <>
                <h2>{t('Couldn’t load categories', 'श्रेणियाँ लोड नहीं हो सकीं', '分类加载失败')}</h2>
                <RetryButton />
              </>
            )}
          </section>
        )}
      </main>
  )
}
