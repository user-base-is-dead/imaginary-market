import type { MenuGroup, MenuRow } from '../components/Menu'
import { openSupport } from '../components/SupportChat'
import { useLocale } from '../state/locale'
import { useStore } from '../state/store'
import { inApp, tellApp } from './host'
import { shortAddress, useMyWallet } from './payoutWallet'

export type OwnView = 'privacy' | 'appearance'

/** The profile's folders, the same in the shop and in Chats. The Android app has its own copy in SettingsScreen.kt. */
export function useProfileMenu(openHere?: (view: OwnView) => void): MenuGroup[] {
  const { t } = useLocale()
  const { me, signOut } = useStore()
  const [wallet] = useMyWallet()
  const stores = me?.stores ?? []
  const guest = Boolean(me?.user?.guest)
  const main = stores.find((s) => s.status === 'approved') ?? stores[0]
  const inPhone = (view: string) => () => tellApp({ event: 'open', path: '/chats?settings=' + view })
  // Chats opens these two in its own panel, the app on its own screens
  const own = (view: OwnView) => (openHere ? { act: () => openHere(view), opens: true } : { to: '/profile/' + view })
  const orders: MenuRow = { icon: 'bag', name: t('My orders', 'मेरे ऑर्डर', '我的订单'), to: '/account' }
  // Someone who bought without an account has their orders and nothing to set up.
  if (guest)
    return [
      { title: t('Guest', 'गेस्ट', '访客'), rows: [orders, { icon: 'headset', name: t('Customer support', 'कस्टमर सपोर्ट', '客服'), act: openSupport }] },
      {
        title: t('Account', 'खाता', '账户'),
        rows: [
          { icon: 'user', name: t('Sign in', 'साइन इन करें', '登录'), to: '/login' },
          { icon: 'signOut', name: t('Leave guest orders', 'गेस्ट ऑर्डर से बाहर निकलें', '退出访客订单'), act: () => void signOut(), danger: true },
        ],
      },
    ]
  return [
    {
      title: t('Profile', 'प्रोफ़ाइल', '资料'),
      rows: [
        { icon: 'user', name: t('My profile', 'मेरी प्रोफ़ाइल', '我的资料'), to: '/profile/details' },
        { icon: 'wallet', name: t('Payout wallet', 'पेआउट वॉलेट', '收款钱包'), to: '/profile/wallet', value: wallet ? shortAddress(wallet) : wallet === null ? t('Not added', 'नहीं जोड़ा', '未添加') : undefined },
        { icon: 'shield', name: t('Security', 'सुरक्षा', '安全'), to: '/profile/security' },
      ],
    },
    {
      title: t('Buy & Sell', 'ख़रीदें और बेचें', '买卖'),
      rows: [
        orders,
        main
          ? { icon: 'store', name: t('My store', 'मेरा स्टोर', '我的店铺'), to: `/sell?store=${main.id}`, value: main.status === 'pending' ? t('Pending', 'समीक्षा जारी', '审核中') : main.status === 'rejected' ? t('Declined', 'अस्वीकृत', '未通过') : undefined }
          : { icon: 'store', name: t('Start selling', 'बेचना शुरू करें', '开始出售'), to: '/sell?store=new' },
        { icon: 'heartFill', name: t('Wishlist', 'पसंदीदा', '心愿单'), to: '/wishlist' },
        { icon: 'thumbUp', name: t('Sales and feedback', 'बिक्री और फ़ीडबैक', '交易与评价'), to: '/profile/feedback' },
      ],
    },
    {
      title: t('Chats', 'चैट', '聊天'),
      rows: [
        { icon: 'eye', name: t('Privacy', 'प्राइवेसी', '隐私'), ...own('privacy') },
        ...(inApp ? [{ icon: 'bell', name: t('Notifications', 'सूचनाएँ', '通知'), act: inPhone('Notifications'), opens: true } satisfies MenuRow] : []),
        { icon: 'sun', name: t('Appearance', 'थीम', '外观'), ...(inApp ? { act: inPhone('Appearance'), opens: true } : own('appearance')) },
      ],
    },
    {
      title: t('Help', 'मदद', '帮助'),
      rows: [
        { icon: 'headset', name: t('Customer support', 'कस्टमर सपोर्ट', '客服'), act: openSupport },
        ...(inApp ? [{ icon: 'refresh', name: t('Updates', 'अपडेट', '更新'), act: inPhone('Updates'), opens: true } satisfies MenuRow] : []),
        { icon: 'signOut', name: t('Sign out', 'साइन आउट करें', '退出登录'), act: () => void signOut(), danger: true },
      ],
    },
  ]
}
