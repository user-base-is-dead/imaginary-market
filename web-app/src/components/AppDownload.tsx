import { useEffect, useState } from 'react'
import { inApp } from '../lib/host'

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
