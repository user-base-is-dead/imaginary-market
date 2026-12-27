const messages: Record<string, [string, string]> = {
  'Can’t reach the server. Check your connection and try again.': ['सर्वर से संपर्क नहीं हुआ। कनेक्शन जाँचकर फिर कोशिश करें।', '无法连接服务器，请检查网络后重试。'],
  'Couldn’t load your cart': ['कार्ट लोड नहीं हुआ', '购物车加载失败'],
  'It will load when the connection is back.': ['कनेक्शन लौटते ही लोड हो जाएगा।', '网络恢复后会自动加载。'],
  'Your cart didn’t save': ['कार्ट सेव नहीं हुआ', '购物车保存失败'],
  'We’ll save it when the connection is back.': ['कनेक्शन लौटते ही सेव कर देंगे।', '网络恢复后会自动保存。'],
  'Couldn’t update your wishlist': ['पसंदीदा सूची अपडेट नहीं हुई', '心愿单更新失败'],
  'Sign in to continue': ['आगे बढ़ने के लिए साइन इन करें', '请先登录'],
  'An account with this email already exists. Sign in instead.': ['इस ईमेल का खाता पहले से है। साइन इन करें।', '该邮箱已注册，请登录。'],
  'Email or password is wrong': ['ईमेल या पासवर्ड गलत है', '邮箱或密码错误'],
  'Too many attempts. Wait a few minutes and try again.': ['कुछ मिनट बाद फिर कोशिश करें।', '尝试次数过多，请稍后重试。'],
  'Something in your cart is no longer available. Remove it and try again.': ['कार्ट में एक आइटम अब उपलब्ध नहीं है। उसे हटाकर फिर कोशिश करें।', '购物车中有商品已下架，请移除后重试。'],
  'Order not found': ['ऑर्डर नहीं मिला', '找不到订单'],
  'Listing not found': ['लिस्टिंग नहीं मिली', '找不到商品'],
  'Store not found': ['स्टोर नहीं मिला', '找不到店铺'],
  'This order can no longer be paid': ['अब इस ऑर्डर का भुगतान नहीं हो सकता', '此订单已无法付款'],
  'The time to pay for this order is over. Order again.': ['इस ऑर्डर के भुगतान का समय निकल गया। फिर से ऑर्डर करें।', '此订单的付款时间已过，请重新下单。'],
  'A price changed while you were shopping. Check the new total and order again.': ['इस बीच कीमत बदल गई। नया कुल देखकर फिर ऑर्डर करें।', '价格已变动，请核对新的总额后重新下单。'],
  'You have 5 unpaid orders. Pay or cancel one of them first.': ['आपके 5 ऑर्डर का भुगतान बाकी है। पहले किसी एक का भुगतान करें या उसे रद्द करें।', '你有 5 个未付款订单，请先付款或取消其中一个。'],
  'This item is not waiting for delivery': ['इस आइटम की डिलीवरी बाकी नहीं है', '此商品不在待发货状态'],
  'This order changed meanwhile. Load the page again.': ['इस बीच ऑर्डर बदल गया। पेज फिर से खोलें।', '订单已有变动，请刷新页面。'],
  'Only unpaid orders can be cancelled here': ['सिर्फ़ बकाया भुगतान वाले ऑर्डर रद्द कर सकते हैं', '仅可取消未付款订单'],
  'Images can be at most 10 MB': ['फ़ोटो अधिकतम 10 MB की हो सकती है', '图片不能超过 10 MB'],
  'The photo could not be saved. Try again in a moment.': ['फ़ोटो सेव नहीं हो पाई। थोड़ी देर में फिर कोशिश करें।', '图片保存失败，请稍后重试。'],
  'Use a PNG, JPG or WebP image': ['PNG, JPG या WebP फ़ोटो चुनें', '请选择 PNG、JPG 或 WebP 图片'],
  'Verify your email address first': ['पहले अपना ईमेल सत्यापित करें', '请先验证你的邮箱'],
  'Wait a minute before asking for a new code': ['नया कोड माँगने से पहले एक मिनट रुकें', '请等待一分钟后再获取新验证码'],
  'This code has expired. Ask for a new one.': ['यह कोड एक्सपायर हो गया है। नया कोड मँगाएँ।', '验证码已过期，请重新获取。'],
  'Too many wrong codes. Ask for a new one.': ['बहुत बार गलत कोड डाला गया। नया कोड मँगाएँ।', '错误次数过多，请重新获取验证码。'],
  'That code is wrong. Check the email and try again.': ['कोड गलत है। ईमेल देखकर फिर कोशिश करें।', '验证码错误，请检查邮件后重试。'],
  'code: Enter the 6-digit code from the email': ['ईमेल में आया 6 अंकों का कोड डालें', '请输入邮件中的 6 位验证码'],
  'We couldn’t send the email right now. Try again in a few minutes.': ['अभी ईमेल नहीं भेजा जा सका। कुछ मिनट बाद फिर कोशिश करें।', '暂时无法发送邮件，请几分钟后重试。'],
  'You can leave feedback once this order is finished': ['ऑर्डर पूरा होने के बाद फ़ीडबैक दे सकते हैं', '订单完成后即可评价'],
  'That account was deleted, so you can’t leave feedback': ['वह खाता मिट चुका है, इसलिए फ़ीडबैक नहीं दे सकते', '该账户已删除，无法评价'],
  'The USDT price isn’t available right now. Try again in a minute.': ['अभी USDT का भाव नहीं मिल रहा। एक मिनट बाद फिर कोशिश करें।', '暂时无法获取 USDT 价格，请稍后重试。'],
  'BNB Smart Chain isn’t answering. Try again in a minute.': ['BNB Smart Chain से जवाब नहीं आ रहा। एक मिनट बाद फिर कोशिश करें।', 'BNB 智能链暂无响应，请稍后重试。'],
  'hash: Paste the full transaction ID. It starts with 0x.': ['पूरा ट्रांज़ैक्शन ID डालें। यह 0x से शुरू होता है।', '请粘贴完整的交易哈希，以 0x 开头。'],
  'That transaction was already used for a payment': ['यह ट्रांज़ैक्शन पहले ही किसी भुगतान में गिना जा चुका है', '该交易已用于付款'],
  'This payment is already being handled': ['इस भुगतान पर काम चल रहा है', '此付款正在处理中'],
  'We’re checking your payment, so this order can’t be canceled now': ['आपका भुगतान जाँचा जा रहा है, इसलिए अभी ऑर्डर रद्द नहीं हो सकता', '正在核对你的付款，暂时无法取消订单'],
  'That address isn’t right. Copy it again from your wallet: it starts with 0x and has 42 characters.': ['पता सही नहीं है। वॉलेट से फिर कॉपी करें: यह 0x से शुरू होता है और 42 अक्षरों का होता है।', '地址不正确。请从钱包重新复制：以 0x 开头，共 42 个字符。'],
  'That is the marketplace’s own wallet. Enter yours.': ['यह मार्केटप्लेस का अपना वॉलेट है। अपना पता डालें।', '这是平台自己的钱包，请输入你的地址。'],
  'That password is wrong': ['पासवर्ड गलत है', '密码错误'],
  'You still have USDT on its way to you. You can delete your account once it has arrived.': ['आपका USDT अभी आना बाकी है। उसके मिलने के बाद अकाउंट डिलीट कर सकते हैं।', '你还有 USDT 未到账，到账后才能删除账号。'],
  'That device is already signed out': ['वह डिवाइस पहले ही साइन आउट है', '该设备已退出登录'],
  'Pick a password different from the old one': ['पुराने से अलग पासवर्ड चुनें', '新密码不能与旧密码相同'],
  'That password is too easy to guess. Pick another.': ['यह पासवर्ड आसानी से पता चल सकता है। दूसरा चुनें।', '这个密码太容易被猜到，请换一个。'],
  'next: Password must be at least 8 characters': ['पासवर्ड कम से कम 8 अक्षर का होना चाहिए', '密码至少需要 8 个字符'],
  'Chat not found': ['यह चैट नहीं मिली', '找不到此聊天'],
  'Paid order item not found': ['यह ऑर्डर नहीं मिला', '找不到此订单'],
  'That is you. Enter someone else’s username.': ['यह आप ही हैं। किसी और का यूज़रनेम डालें।', '这是你自己，请输入其他人的用户名。'],
  'name: Name the group': ['ग्रुप का नाम डालें', '请输入群组名称'],
  'Only the person who made this group can add people': ['सिर्फ़ ग्रुप बनाने वाला लोगों को जोड़ सकता है', '只有群主可以添加成员'],
  'Only the person who made this group can remove people': ['सिर्फ़ ग्रुप बनाने वाला लोगों को हटा सकता है', '只有群主可以移除成员'],
  'A group can have up to 50 people': ['एक ग्रुप में ज़्यादा से ज़्यादा 50 लोग हो सकते हैं', '一个群组最多 50 人'],
  'body: Keep it under 2000 characters': ['2000 अक्षरों से कम लिखें', '请控制在 2000 字以内'],
  'body: Keep it under 500 characters': ['500 अक्षरों से कम लिखें', '请控制在 500 字以内'],
}

export function localizedMessage(text: string) {
  const lang = document.documentElement.lang
  // two that carry a username
  const [, missing] = /^There is no user called (@.+)$/.exec(text) ?? []
  if (missing) return lang === 'hi-IN' ? `${missing} नाम का कोई यूज़र नहीं है` : lang === 'zh-CN' ? `没有名为 ${missing} 的用户` : text
  const [, there] = /^(@.+) is already here$/.exec(text) ?? []
  if (there) return lang === 'hi-IN' ? `${there} पहले से ग्रुप में हैं` : lang === 'zh-CN' ? `${there} 已在群中` : text
  // the cart: somebody else was faster
  const [, left, some] = /^Only (\d+) left of (.+)\. Lower the quantity and try again\.$/.exec(text) ?? []
  if (left) return lang === 'hi-IN' ? `${some} के सिर्फ़ ${left} बचे हैं। मात्रा कम करके फिर कोशिश करें।` : lang === 'zh-CN' ? `${some} 仅剩 ${left} 件，请减少数量后重试。` : text
  const [, gone] = /^(.+) just sold out\. Remove it and try again\.$/.exec(text) ?? []
  if (gone) return lang === 'hi-IN' ? `${gone} अभी-अभी बिक गया। उसे हटाकर फिर कोशिश करें।` : lang === 'zh-CN' ? `${gone} 刚刚售罄，请移除后重试。` : text
  if (!Object.hasOwn(messages, text)) return text
  return lang === 'hi-IN' ? messages[text][0] : lang === 'zh-CN' ? messages[text][1] : text
}
