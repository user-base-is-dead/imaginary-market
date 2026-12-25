import { useEffect, useState } from 'react'
import { useNavigationType } from 'react-router'
import { connectRealtime } from '../chats/api/realtime.js'
import { useTitle } from '../lib/useTitle'
import WalletPage from '../wallet/pages/WalletPage.jsx'
import { WalletErrorBoundary } from '../wallet/pages/WalletLoadError.jsx'

/** The crypto wallet. It is only there while it is looked at; keys never stay behind in the page. */
export default function Wallet() {
  useTitle('Wallet')
  const how = useNavigationType()
  // Opened from the switch it goes on where it was left; Back and a reload have the place in the history.
  const [resume] = useState(how !== 'POP')
  useEffect(() => {
    const changed = () => window.dispatchEvent(new Event('wallet-order-changed'))
    const live = connectRealtime({ onReady: changed, onEvent: (event) => event === 'wallet.order' && changed() })
    return () => live.close()
  }, [])
  return <WalletErrorBoundary>{(attempt) => <WalletPage key={attempt} resume={resume} />}</WalletErrorBoundary>
}
