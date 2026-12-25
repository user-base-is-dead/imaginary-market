import { useState } from 'react'
import { useNavigate } from 'react-router'
import { ordersApi } from '../api'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import Icon from './Icon'

/** Opens the chat about a bought item in Chats. The first one to press it makes the chat, with buyer and seller in it. */
export default function OrderChat({ id }: { id: string }) {
  const { t } = useLocale()
  const { toast } = useStore()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const open = async () => {
    setBusy(true)
    try {
      const { chat } = await ordersApi.chat(id)
      navigate('/chats?chat=' + chat)
    } catch (e) {
      toast({ title: (e as Error).message, tone: 'error' })
    }
    setBusy(false) // the page is still there behind Chats
  }
  return (
    <div className="ochat">
      <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void open()}>
        <Icon name="chat" size={16} /> {t('Chat about this order', 'इस ऑर्डर पर चैट', '聊聊这个订单')}
      </button>
    </div>
  )
}
