import type { ReactNode } from 'react'

/** The coin of a currency, as one flat picture. It is decoration: say the currency's name next to it or in a label. */
const line = (d: string) => (
  <g transform="translate(16 16) scale(.86) translate(-12 -12)" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </g>
)
const coins: Record<'INR' | 'USD' | 'USDT' | 'CNY', [string, ReactNode]> = {
  INR: ['#e8751a', line('M6.5 4h11M6.5 8.7h11M6.5 4h3.2c6.2 0 6.2 9.4 0 9.4H6.5l7.6 6.8')],
  USD: ['#2f6fd0', line('M12 2.5v19M16.6 6.2H9.9a3 3 0 0 0 0 5.9h4.2a3 3 0 0 1 0 5.9H7')],
  CNY: ['#d3343a', line('M12 11.5V20.5M12 11.5L6.5 3.8M12 11.5l5.5-7.7M7 11.8h10M7 16h10')],
  USDT: [
    '#26a17b',
    <path
      fill="#fff"
      d="M17.922 17.383v-.002c-.11.008-.677.042-1.942.042-1.01 0-1.721-.03-1.971-.042v.003c-3.888-.171-6.79-.848-6.79-1.658 0-.809 2.902-1.486 6.79-1.66v2.644c.254.018.982.061 1.988.061 1.207 0 1.812-.05 1.925-.06v-2.643c3.88.173 6.775.85 6.775 1.658 0 .81-2.895 1.485-6.775 1.657m0-3.59v-2.366h5.414V7.819H8.595v3.608h5.414v2.365c-4.4.202-7.709 1.074-7.709 2.118 0 1.044 3.309 1.915 7.709 2.118v7.582h3.913v-7.584c4.393-.202 7.694-1.073 7.694-2.116 0-1.043-3.301-1.914-7.694-2.117"
    />,
  ],
}

export default function CurrencyLogo({ code, size = 20 }: { code: keyof typeof coins; size?: number }) {
  const [paint, mark] = coins[code]
  return (
    <svg className="coin" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" focusable="false">
      <circle cx="16" cy="16" r="16" fill={paint} />
      {mark}
    </svg>
  )
}
