import { useEffect } from 'react'
import { useNavigationType } from 'react-router'
import { connectRealtime } from '../chats/api/realtime.js'
import { useTitle } from '../lib/useTitle'
import WalletPage from '../wallet/pages/WalletPage.jsx'
import { WalletErrorBoundary } from '../wallet/pages/WalletLoadError.jsx'

/** The crypto wallet. After the first visit it waits behind the shop, asleep; pages with keys or passwords are closed as soon as it is left. */
export default function Wallet({ shown }: { shown: boolean }) {
  useTitle('Wallet')
  const how = useNavigationType()
  // Opened from the switch it goes on where it was left; Back and a reload have the place in the history.
  const resume = how !== 'POP'
  useEffect(() => {
    const changed = () => window.dispatchEvent(new Event('wallet-order-changed'))
    const live = connectRealtime({ onReady: changed, onEvent: (event) => event === 'wallet.order' && changed() })
    return () => live.close()
  }, [])
  return <WalletErrorBoundary>{(attempt) => <WalletPage key={attempt} resume={resume} shown={shown} />}</WalletErrorBoundary>
}
