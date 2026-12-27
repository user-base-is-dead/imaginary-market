// Keep the wordmark and OTP readable with remote images and embedded CSS disabled.
const font = "Inter,'Segoe UI',Helvetica,Arial,sans-serif"
const mono = "'SFMono-Regular',Consolas,'Liberation Mono','Courier New',monospace"

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)
}

export function verificationEmail({ name, code, minutes, expiresAt }: { name: string; code: string; minutes: number; expiresAt: Date }) {
  const first = name.trim().split(/\s+/)[0]
  const greeting = first ? `Hello ${first},` : 'Hello,'
  const subject = 'Verify your email for imaginary'
  const duration = `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`
  const timeZone = 'Asia/Kolkata'
  const date = expiresAt.toLocaleDateString('en-GB', { timeZone, day: 'numeric', month: 'short', year: 'numeric' })
  const time = expiresAt.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true })
  const expiry = `${time} IST`
  const instructions = 'Enter this code on imaginary to confirm your email address.'
  const security = 'Keep this code private. Our team will never ask you to share it.'
  const unsolicited = 'If you didn’t request this code, you can ignore this email.'
  const text = `${greeting}

${instructions}

${code}

Valid for ${duration}. Expires at ${expiry} on ${date}.

${security}

${unsolicited}

imaginary`

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>${subject}</title>
  <style>
    @media screen and (max-width: 520px) {
      .outer { padding: 12px 8px !important; }
      .letter { padding: 24px 20px !important; }
      .masthead { padding: 18px 20px !important; }
      .digits { font-size: 32px !important; letter-spacing: 5px !important; padding-left: 5px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f3f5f8;-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;opacity:0;">Your verification code expires at ${expiry} on ${date}. Only enter it on imaginary.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f3f5f8">
    <tr><td class="outer" align="center" style="padding:36px 12px;">
      <!--[if mso]><table role="presentation" width="536" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:536px;">
        <tr><td class="masthead" bgcolor="#111722" style="padding:22px 36px;border-radius:12px 12px 0 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr>
              <td style="font-family:${font};font-size:24px;line-height:28px;font-weight:800;letter-spacing:-1px;color:#ffffff;"><span style="color:#ff692e;font-style:italic;">im</span>aginary</td>
              <td align="right" style="font-family:${font};font-size:12px;line-height:18px;color:#ced5e0;">Account security</td>
            </tr>
          </table>
        </td></tr>
        <tr><td class="letter" bgcolor="#ffffff" style="padding:30px 36px;border:1px solid #dfe4eb;border-top:0;border-radius:0 0 12px 12px;font-family:${font};color:#141923;">
          <h1 style="margin:0 0 16px;font-size:26px;line-height:33px;letter-spacing:-0.7px;font-weight:700;color:#141923;">Verify your email</h1>
          <p style="margin:0 0 6px;font-size:15px;line-height:23px;color:#364154;word-break:break-word;overflow-wrap:anywhere;">${escapeHtml(greeting)}</p>
          <p style="margin:0 0 22px;font-size:15px;line-height:23px;color:#364154;">${instructions}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td align="center" bgcolor="#f5f7fa" style="padding:20px 8px;border:1px solid #dfe5ed;border-radius:8px;">
              <div style="font-family:${font};font-size:11px;line-height:16px;letter-spacing:1.5px;font-weight:700;color:#556175;">ONE-TIME CODE</div>
              <div class="digits" dir="ltr" style="margin:6px 0 14px;font-family:${mono};font-size:40px;line-height:50px;font-weight:700;letter-spacing:8px;padding-left:8px;color:#111722;white-space:nowrap;user-select:all;">${escapeHtml(code)}</div>
              <div style="font-family:${font};font-size:14px;line-height:22px;color:#3b4759;">Expires at <strong style="color:#b53b0b;white-space:nowrap;">${expiry}</strong></div>
              <div style="font-family:${font};font-size:13px;line-height:20px;color:#556175;">${date} &nbsp;&middot;&nbsp; Valid for ${duration}</div>
            </td></tr>
          </table>
          <p style="margin:22px 0 0;font-size:14px;line-height:22px;color:#445064;">${security}</p>
          <p style="margin:22px 0 0;padding-top:18px;border-top:1px solid #e3e7ed;font-size:13px;line-height:20px;color:#596477;">${unsolicited}</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`
  return { subject, text, html }
}

/** A guest has no account to look in, so their order comes to them: whoever has this link can open it. */
export function orderEmail({ code, link }: { code: string; link: string }) {
  const intro = 'Pay for it, follow it, chat with the seller and see what they deliver on your order page. Open it with this link on any phone or computer.'
  const advice = 'Keep this link private: anyone who has it can open your order. If you didn’t order anything, you can ignore this email.'
  const text = `Your order ${code}\n\n${intro}\n\n${link}\n\n${advice}\n\nimaginary`
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>Your order ${escapeHtml(code)}</title></head>
<body style="margin:0;padding:0;background-color:#f5f4f0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f4f0"><tr><td align="center" style="padding:36px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:536px;">
      <tr><td bgcolor="#1e1d1a" style="padding:22px 28px;border-radius:12px 12px 0 0;font-family:${font};font-size:24px;line-height:28px;font-weight:800;letter-spacing:-1px;color:#ffffff;"><span style="color:#ff692e;font-style:italic;">im</span>aginary</td></tr>
      <tr><td bgcolor="#ffffff" style="padding:28px;border:1px solid #e4e1da;border-top:0;border-radius:0 0 12px 12px;font-family:${font};font-size:15px;line-height:23px;color:#3a3833;">
        <h1 style="margin:0 0 14px;font-size:23px;line-height:30px;font-weight:700;color:#1e1d1a;">Your order ${escapeHtml(code)}</h1>
        <p style="margin:0 0 20px;">${intro}</p>
        <a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;border-radius:9px;background-color:#bf4f20;color:#ffffff;font-weight:700;text-decoration:none;">Open your order</a>
        <p style="margin:20px 0 0;font-size:13px;line-height:20px;color:#78736a;">${advice}</p>
      </td></tr>
    </table>
  </td></tr></table>
</body>
</html>`
  return { subject: `Your order ${code} · imaginary`, text, html }
}

/** Tells the account's owner that something about its security changed. */
export function securityEmail({ name, title, intro, facts = [], at, link }: { name: string; title: string; intro: string; facts?: [string, string][]; at: Date; link: string }) {
  const first = name.trim().split(/\s+/)[0]
  const greeting = first ? `Hello ${first},` : 'Hello,'
  const when = at.toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) + ' IST'
  const rows: [string, string][] = [...facts, ['Time', when]]
  const advice = 'If this was you, there is nothing to do. If it wasn’t, change your password now: that signs out every other device.'
  const text = `${greeting}

${intro}

${rows.map(([k, v]) => k + ': ' + v).join('\n')}

${advice}
${link}

imaginary`
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${title}</title></head>
<body style="margin:0;padding:0;background-color:#f5f4f0;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f4f0"><tr><td align="center" style="padding:36px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:536px;">
      <tr><td bgcolor="#1e1d1a" style="padding:22px 28px;border-radius:12px 12px 0 0;font-family:${font};font-size:24px;line-height:28px;font-weight:800;letter-spacing:-1px;color:#ffffff;"><span style="color:#ff692e;font-style:italic;">im</span>aginary</td></tr>
      <tr><td bgcolor="#ffffff" style="padding:28px;border:1px solid #e4e1da;border-top:0;border-radius:0 0 12px 12px;font-family:${font};font-size:15px;line-height:23px;color:#3a3833;">
        <h1 style="margin:0 0 14px;font-size:23px;line-height:30px;font-weight:700;color:#1e1d1a;">${escapeHtml(title)}</h1>
        <p style="margin:0 0 6px;">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 18px;">${escapeHtml(intro)}</p>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f4f0" style="border-radius:8px;">
          ${rows.map(([k, v]) => `<tr><td style="padding:9px 14px;font-family:${font};font-size:13px;color:#78736a;vertical-align:top;white-space:nowrap;">${escapeHtml(k)}</td><td style="padding:9px 14px;font-family:${font};font-size:14px;font-weight:600;color:#1e1d1a;word-break:break-word;">${escapeHtml(v)}</td></tr>`).join('')}
        </table>
        <p style="margin:18px 0;">${advice}</p>
        <a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;border-radius:9px;background-color:#bf4f20;color:#ffffff;font-weight:700;text-decoration:none;">Check your devices</a>
      </td></tr>
    </table>
  </td></tr></table>
</body>
</html>`
  return { subject: title + ' · imaginary', text, html }
}
