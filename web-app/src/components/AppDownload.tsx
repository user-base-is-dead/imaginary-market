import { useEffect, useState } from 'react'
import { inApp } from '../lib/host'
import { useLocale } from '../state/locale'
import Icon from './Icon'

interface ReleaseInfo {
  versionName: string
  downloadUrl: string
}

let cached: ReleaseInfo | null | undefined
let inflight: Promise<ReleaseInfo | null> | null = null

function loadLatest(): Promise<ReleaseInfo | null> {
  if (cached !== undefined) return Promise.resolve(cached)
  if (inflight) return inflight
  inflight = fetch('/v1/app/version?platform=android')
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { latest?: { versionName?: string; downloadUrl?: string } | null } | null) => {
      const url = d?.latest?.downloadUrl
      cached = url ? { versionName: d.latest?.versionName || '1.0', downloadUrl: url } : null
      return cached
    })
    .catch(() => {
      cached = null
      return null
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

export function useAndroidRelease(): ReleaseInfo | null {
  const [release, setRelease] = useState<ReleaseInfo | null>(() => (cached === undefined ? null : cached))
  useEffect(() => {
    if (inApp) return
    let live = true
    void loadLatest().then((r) => {
      if (live) setRelease(r)
    })
    return () => {
      live = false
    }
  }, [])
  return inApp ? null : release
}

export function AppFooterBanner() {
  const { t } = useLocale()
  const release = useAndroidRelease()
  if (!release) return null
  return (
    <footer className="container shop-ftr">
      <div className="panel shop-ftr__card">
        <div className="shop-ftr__info">
          <span className="shop-ftr__icon">
            <Icon name="phone" size={18} />
          </span>
          <div>
            <b>{t('Imaginary Market for Android', 'Imaginary Market Android ऐप', 'Imaginary Market Android 应用')}</b>
            <small>{t(`Version ${release.versionName} · Direct APK download`, `वर्ज़न ${release.versionName} · सीधा APK डाउनलोड`, `版本 ${release.versionName} · 官方 APK 下载`)}</small>
          </div>
        </div>
        <a href={release.downloadUrl} download className="btn btn--primary btn--sm">
          <Icon name="phone" size={16} />
          {t('Download APK', 'ऐप डाउनलोड करें', '下载 APK')}
        </a>
      </div>
    </footer>
  )
}
