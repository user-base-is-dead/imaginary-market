/* Chats and the wallet are written in JavaScript. What the rest of the site uses of them is described here and in the
   small .d.ts files next to them. */
declare module '*.jsx' {
  import type { ComponentType, ReactNode } from 'react'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const component: ComponentType<any>
  export default component
  export const AlertsPage: ComponentType<{ onBack: () => void }>
  export const WalletErrorBoundary: ComponentType<{ children: (attempt: number) => ReactNode }>
}
