import nodemailer from 'nodemailer'
import { env } from '../env.js'

/*
 * Outgoing mail over SMTP (e.g. a Hostinger business mailbox: smtp.hostinger.com,
 * port 465). Without SMTP settings in development, mail is printed to the
 * console instead, so sign-up still works on a laptop.
 */

const transport = env.smtp
  ? nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
      auth: { user: env.smtp.user, pass: env.smtp.pass },
    })
  : null

export interface Mail {
  to: string
  subject: string
  text: string
  html: string
}

export async function sendMail(mail: Mail) {
  if (!transport) {
    console.log(`\n[mail] SMTP is not set up, so this email was not sent.\n  To: ${mail.to}\n  Subject: ${mail.subject}\n  ${mail.text.replaceAll('\n', '\n  ')}\n`)
    return
  }
  await transport.sendMail({ from: env.smtp!.from, ...mail })
}

/** Checks the SMTP login once at startup, so a wrong password shows up in the log right away. */
export async function checkMail() {
  if (!transport) {
    console.log('[mail] SMTP is not set up: verification codes will be printed here instead of emailed.')
    return
  }
  try {
    await transport.verify()
    console.log(`[mail] Connected to ${env.smtp!.host} as ${env.smtp!.user}.`)
  } catch (e) {
    console.error(`[mail] Could not sign in to ${env.smtp!.host}: ${(e as Error).message}`)
  }
}

export async function sendStaffMail(to:string,subject:string,text:string,parent?:string) {
  if(!transport || !env.smtp) throw new Error('SMTP unavailable')
  const result = await transport.sendMail({from:env.smtp.from,to,subject,text,inReplyTo:parent,references:parent})
  return result.messageId
}
