import { inArray } from 'drizzle-orm'
import { db, schema } from '../db/client.js'
import { env } from '../env.js'
import { fail } from './http.js'

/*
 * Chats, groups, channels and wallets have a server of their own, written in C++ (backend/cpp-backend). It uses the same
 * accounts and the same database, and asks this server who someone is (routes/internal.ts). The other way round, this file
 * tells it what changed here: who was signed out, who has a new name, what the team says in an order's chat.
 */
const { url, key } = env.chatServer
const U = schema.users

async function send(path: string, body: object) {
  const r = await fetch(`${url}/internal${path}`, {
    method: 'POST',
    headers: { 'x-internal-key': key, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  })
  if (!r.ok) throw Error('it answered ' + r.status)
  return r.status === 204 ? null : ((await r.json()) as unknown)
}

/** News that nobody waits for. A chat server that is off has nothing to forget, and asks again once it runs. */
function tell(path: string, body: object) {
  if (key) void send(path, body).catch((e) => console.error(`[chat] The chat server did not hear of ${path}:`, (e as Error).message))
}

/** These devices were signed out: their open chats close at once. */
export function devicesSignedOut(devices: number[]) {
  if (devices.length) tell('/sessions/ended', { devices: devices.map(String) })
}

/** Someone's name, picture or rights changed, or the account is gone. */
export function peopleChanged(uids: number[]) {
  if (uids.length) tell('/users/changed', { users: uids.map(String) })
}
export async function userChanged(...ids: string[]) {
  if (key && ids.length) peopleChanged((await db.select({ uid: U.uid }).from(U).where(inArray(U.id, ids))).map((u) => u.uid))
}

/** A group or channel was closed, opened again, or lost someone. */
export const roomChanged = (chatId: string) => tell(`/rooms/${chatId}/changed`, {})

/** Something a person waits for. They hear it when the chat server doesn't answer. */
async function ask<T>(path: string, body: object): Promise<T> {
  try {
    if (!key) throw Error('it is not running')
    return (await send(path, body)) as T
  } catch (e) {
    console.error(`[chat] The chat server did not do ${path}:`, (e as Error).message)
    return fail(503, 'Chats aren’t available right now. Try again in a moment.')
  }
}

export const makeOrderChat = async (chat: { itemId: string; title: string; about: string; members: number[] }) =>
  (await ask<{ chatId: string }>('/orders', { ...chat, members: chat.members.map(String) })).chatId

/** Writes into a chat: as the team, or for the person whose number is given. */
export const writeInChat = async (chatId: string, text: string, sender?: number) =>
  (await ask<{ id: string }>(`/rooms/${chatId}/messages`, { ciphertext: Buffer.from(text).toString('base64'), ...(sender && { sender: String(sender) }) })).id
