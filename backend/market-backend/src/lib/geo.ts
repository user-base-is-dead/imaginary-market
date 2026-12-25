import { isIP } from 'node:net'
import { createRequire } from 'node:module'
import { getConnInfo } from '@hono/node-server/conninfo'
import type { Context } from 'hono'
import { open, type Reader } from 'maxmind'
import { env } from '../env.js'

/*
 * Where a request comes from. The location data is a file on this server (IP Geolocation by DB-IP, CC BY 4.0),
 * so nobody's address is ever sent to another service. It is as exact as such data gets: the country is
 * nearly always right, the city often only close.
 */
type City = { country_code?: string; state1?: string; city?: string }
type Network = { autonomous_system_organization?: string }

const file = createRequire(import.meta.url).resolve
const lazy = <T>(name: string) => {
  let db: Promise<Reader<T & object> | null> | undefined
  return () =>
    (db ??= open<T & object>(file('@ip-location-db/' + name)).catch((e) => {
      console.error('Location data is missing, so sign-ins show no place:', (e as Error).message)
      return null
    }))
}
const city4 = lazy<City>('dbip-city-mmdb/dbip-city-ipv4.mmdb')
const city6 = lazy<City>('dbip-city-mmdb/dbip-city-ipv6.mmdb')
const networks = lazy<Network>('asn-mmdb/asn.mmdb')

const PRIVATE = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1?$|f[cd]|fe[89ab])/i
const clean = (ip: string) => {
  const s = ip.trim().replace(/^::ffff:(?=\d+\.)/i, '')
  return isIP(s) ? s : ''
}
export const isPrivate = (ip: string) => !ip || PRIVATE.test(ip)

/**
 * The visitor's address. X-Forwarded-For can be typed by anyone, so it only counts when the request reached us
 * through our own proxy, and only the entry that proxy added (PROXY_HOPS from the end).
 */
export function clientIp(c: Context): string {
  let peer = ''
  try {
    peer = clean(getConnInfo(c).remote.address ?? '')
  } catch {
    // No socket behind the request: a test.
  }
  if (!isPrivate(peer)) return peer
  const chain = (c.req.header('x-forwarded-for') ?? '').split(',').map(clean).filter(Boolean)
  // Proxies on our own machine or network add their private addresses at the end.
  const beyond = chain.slice(0, chain.findLastIndex((ip) => !isPrivate(ip)) + 1)
  return beyond.at(-Math.min(env.proxyHops, beyond.length)) || chain.at(-1) || peer
}

/* ------------------------------- Time zones ------------------------------- */

/** The browser says its time zone with every call. */
export function clientZone(c: Context): string {
  const zone = c.req.header('x-timezone') ?? ''
  if (!zone || zone.length > 64) return ''
  try {
    return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone
  } catch {
    return ''
  }
}
const zonesOf = (country: string): string[] => {
  try {
    return (new Intl.Locale('und-' + country) as Intl.Locale & { getTimeZones(): string[] | undefined }).getTimeZones() ?? []
  } catch {
    return []
  }
}
let zoneCountry: Map<string, string> | undefined
export function countryOfZone(zone: string): string {
  if (!zoneCountry) {
    zoneCountry = new Map()
    const A = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
    for (const a of A) for (const b of A) for (const z of zonesOf(a + b)) if (!zoneCountry.has(z)) zoneCountry.set(z, a + b)
  }
  return zoneCountry.get(zone) ?? ''
}
const offset = (timeZone: string, at: Date) => new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value
/** Whether a clock set to this zone shows a time that is normal in that country right now. */
function clockFits(zone: string, country: string) {
  const zones = zonesOf(country)
  const now = new Date()
  return !zones.length || zones.some((z) => offset(z, now) === offset(zone, now))
}

/* ---------------------------------- Place --------------------------------- */

// Companies that rent out servers. People at home or on a phone don't come from there; VPNs and proxies do.
const HOSTS =
  /\b(m247|datacamp|cdn77|mullvad|nordvpn|tefincom|surfshark|expressvpn|protonvpn|proton ag|private internet access|windscribe|cyberghost|digital ?ocean|ovh|hetzner|linode|akamai|vultr|choopa|constant company|leaseweb|contabo|scaleway|online s\.?a\.?s|amazon|aws|google cloud|google llc|microsoft|azure|oracle|alibaba|tencent cloud|cloudflare|fastly|hostinger|ionos|1&1|psychz|quadranet|colocrossing|hostwinds|zenlayer|clouvider|packethub|worldstream|servers?\.com|gthost|upcloud|kamatera|hostroyale|xtom|stark industries|hosting|vps|vpn|data ?cent(?:er|re)|dedicated servers?|cloud (?:services|hosting)|tor exit)\b/i

export interface Place {
  /** two letters, or empty when unknown */
  country: string
  region: string
  city: string
  /** the internet provider */
  network: string
  /** on this machine or its own network: there is no public address to look up */
  local: boolean
  /** why it may be a VPN or proxy: its network rents out servers, or the device's clock belongs elsewhere */
  vpn: '' | 'network' | 'clock'
}

export async function placeOf(ip: string, zone = ''): Promise<Place> {
  if (isPrivate(ip)) return { country: countryOfZone(zone), region: '', city: '', network: '', local: true, vpn: '' }
  const [city, asn] = await Promise.all([(isIP(ip) === 6 ? city6 : city4)(), networks()])
  const at = city?.get(ip)
  const country = /^[A-Z]{2}$/.test(at?.country_code ?? '') ? at!.country_code! : ''
  const network = asn?.get(ip)?.autonomous_system_organization ?? ''
  return {
    country,
    region: at?.state1 ?? '',
    city: (at?.city ?? '').replace(/\s*\(.*\)$/, ''),
    network,
    local: false,
    vpn: HOSTS.test(network) ? 'network' : zone && country && !clockFits(zone, country) ? 'clock' : '',
  }
}

/* --------------------------------- Device --------------------------------- */

export type DeviceType = 'computer' | 'phone' | 'tablet'
export function deviceOf(agent: string): { browser: string; system: string; type: DeviceType } {
  const pick = (list: [RegExp, string][]) => list.find(([r]) => r.test(agent))?.[1] ?? ''
  const system = pick([
    [/iPhone|iPod/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/CrOS/, 'ChromeOS'],
    [/Mac OS X|Macintosh/, 'Mac'],
    [/Linux|X11/, 'Linux'],
  ])
  const browser = pick([
    [/ImaginaryMarketApp\//, 'Imaginary Market app'],
    [/Edg(e|A|iOS)?\//, 'Edge'],
    [/OPR\/|Opera|OPX\//, 'Opera'],
    [/SamsungBrowser\//, 'Samsung Internet'],
    [/YaBrowser\//, 'Yandex'],
    [/Firefox\/|FxiOS\//, 'Firefox'],
    [/Electron\//, 'Desktop app'],
    [/Chrome\/|CriOS\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ])
  const type = system === 'iPad' || (system === 'Android' && !/Mobile/.test(agent)) ? 'tablet' : system === 'iPhone' || system === 'Android' ? 'phone' : 'computer'
  return { browser, system, type }
}
