import type { OrderItem, SellerOrderItem } from '../api/types'
import { useLocale } from '../state/locale'
import Icon, { type IconName } from './Icon'
import './BuyMode.css'

/** Where the money of an escrow item is right now, told from the reader's side. */
export default function EscrowNote({ item, side }: { item: OrderItem | SellerOrderItem; side: 'buyer' | 'seller' }) {
  const { t, date } = useLocale()
  if (!item.escrow) return null
  const buyer = side === 'buyer'
  const by = item.releaseAt ? date(item.releaseAt, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''
  const states: Record<NonNullable<typeof item.escrow>, [IconName, string, string]> = {
    held: [
      'lock',
      t('Money is held in escrow', 'पैसा एस्क्रो में सुरक्षित है', '款项由平台担保保管'),
      item.status === 'delivered'
        ? buyer
          ? t(`Check what you received, then confirm. Without an answer from you, the seller is paid on ${by}.`, `मिला हुआ सामान जाँचें, फिर पुष्टि करें। जवाब न देने पर ${by} को विक्रेता को भुगतान हो जाएगा।`, `请核对收到的内容并确认。若不处理，将于 ${by} 付款给卖家。`)
          : t(`Waiting for the buyer to confirm. Paid to you by ${by} at the latest, unless they report a problem.`, `खरीदार की पुष्टि का इंतज़ार है। शिकायत न हुई तो ${by} तक आपको मिल जाएगा।`, `等待买家确认。若无问题反馈，最迟 ${by} 付款给你。`)
        : buyer
          ? t('The seller is paid only after delivery and your confirmation.', 'डिलीवरी और आपकी पुष्टि के बाद ही विक्रेता को भुगतान होगा।', '卖家交付并由你确认后才会收到款项。')
          : t('Deliver it. You are paid once the buyer confirms.', 'डिलीवर करें। खरीदार की पुष्टि के बाद आपको भुगतान होगा।', '请发货，买家确认后你将收到款项。'),
    ],
    disputed: [
      'alert',
      t('An admin is checking a problem', 'एडमिन समस्या की जाँच कर रहे हैं', '管理员正在核查问题'),
      t('The money stays held until the decision. Add proof in the group chat.', 'फ़ैसला होने तक पैसा रुका रहेगा। ग्रुप चैट में सबूत डालें।', '作出决定前款项将继续保管。请在群聊中提供证据。'),
    ],
    released: [
      'shieldCheck',
      buyer ? t('Seller paid', 'विक्रेता को भुगतान हुआ', '已付款给卖家') : t('Released to you', 'आपको जारी हुआ', '款项已释放给你'),
      t('This escrow is complete.', 'यह एस्क्रो पूरा हो गया।', '此担保交易已完成。'),
    ],
    refunded: [
      'refresh',
      buyer ? t('Refund approved', 'रिफ़ंड मंज़ूर हुआ', '退款已批准') : t('Refunded to the buyer', 'खरीदार को रिफ़ंड हुआ', '已退款给买家'),
      buyer ? t('The item price and your fees come back to you.', 'सामान की कीमत और आपकी फ़ीस वापस मिलेगी।', '商品金额和你的手续费将退还给你。') : t('You are not paid for this item.', 'इस आइटम का भुगतान आपको नहीं मिलेगा।', '你不会收到此商品的款项。'),
    ],
  }
  const [icon, title, body] = states[item.escrow]
  return (
    <div className={'escrow-note escrow-note--' + item.escrow}>
      <Icon name={icon} size={20} />
      <div>
        <b>{title}</b>
        <p>{body}</p>
        {item.disputeReason && item.escrow === 'disputed' && (
          <p className="escrow-note__quote">
            <b>{t('Reported:', 'शिकायत:', '反馈内容：')}</b> {item.disputeReason}
          </p>
        )}
        {item.settleNote && (
          <p className="escrow-note__quote">
            <b>{item.escrow === 'refunded' ? t('Reason:', 'वजह:', '原因：') : t('Admin’s decision:', 'एडमिन का फ़ैसला:', '管理员决定：')}</b> {item.settleNote}
          </p>
        )}
      </div>
    </div>
  )
}
