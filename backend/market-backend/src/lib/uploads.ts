import type { Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'
import { limit } from './auth.js'
import { fail, type AppEnv } from './http.js'
import { savePhoto, type PhotoKind } from './photos.js'
import { queue } from './queue.js'

/** The most a photo may weigh when it arrives. Pages and apps can be changed by anyone, so this is checked here and nowhere else. */
export const MAX_IMAGE = 1024 * 1024
export const TOO_BIG = 'Photos can be at most 1 MB'
const HOUR = 3_600_000
/** A photo sent in a chat is removed after this long. */
export const CHAT_PHOTO_HOURS = 24

/**
 * Uploads are only read while there is memory for them, however many people send one at the same moment: the others wait at the
 * door, unread. Photos that were made small on the device have a line of their own, so a few big ones never hold them up.
 */
const MB = 1024 * 1024
const SMALL = MB / 2
const small = queue(24 * MB)
const big = queue(32 * MB)
export const roomForUpload = createMiddleware(async (c, next) => {
  const size = Number(c.req.header('content-length')) || MAX_IMAGE
  await (size <= SMALL ? small : big)(next, { size })
})

/**
 * Refuses a photo that is too big. An answer in the middle of an upload reads as a broken connection, so the rest of one that
 * is only a photo too big is let run out first, unread and unkept. Anything bigger than that is cut off.
 */
export async function tooBig(c: Context): Promise<never> {
  if (Number(c.req.header('content-length')) <= 24 * MB) await c.req.raw.body?.pipeTo(new WritableStream()).catch(() => undefined)
  return fail(413, TOO_BIG)
}
const maxSize = bodyLimit({ maxSize: MAX_IMAGE + 64 * 1024, onError: tooBig })
export const uploadLimit = createMiddleware((c, next) => maxSize(c, () => roomForUpload(c, next) as Promise<void>))

async function bytesOf(file: unknown) {
  if (!(file instanceof File)) fail(400, 'Choose an image to upload')
  if (file.size > MAX_IMAGE) fail(413, TOO_BIG)
  return Buffer.from(await file.arrayBuffer())
}

/** Takes an uploaded PNG, JPG or WebP, makes it small and returns its address. */
export async function saveUpload(c: Context<AppEnv>, kind: PhotoKind, userId: string) {
  return savePhoto(await bytesOf((await c.req.parseBody()).file), kind, userId)
}

/**
 * A chat message: JSON, or a form with the same JSON in "data" and a picture in "photo".
 * With a picture the words may be empty.
 */
export async function readMessage<T extends z.ZodRawShape>(c: Context<AppEnv>, max: number, more: T) {
  const form = (c.req.header('content-type') ?? '').startsWith('multipart/form-data') ? await c.req.parseBody() : null
  let raw: unknown
  try {
    raw = form ? JSON.parse(String(form.data ?? '{}')) : await c.req.json()
  } catch {
    fail(400, 'Request body must be JSON')
  }
  const picture = form?.photo ? await bytesOf(form.photo) : null
  const words = z.string().trim().max(max, `Keep it under ${max} characters`)
  const input = z.object({ ...more, body: picture ? words.default('') : words.min(1, 'Type a message') }).safeParse(raw)
  if (!input.success) {
    const issue = input.error.issues[0]
    fail(422, `${issue.path.length ? issue.path.join('.') + ': ' : ''}${issue.message}`)
  }
  return { ...input.data, picture }
}

/** Stores the picture of a message for a day. `who` is what the limit counts by: a person, or a guest. */
export async function chatPhoto(picture: Buffer | null, who: string, userId: string | null) {
  if (!picture) return {}
  limit('chat-photo:' + who, 20, HOUR)
  limit('chat-photo-day:' + who, 60, 24 * HOUR)
  const photoUntil = new Date(Date.now() + CHAT_PHOTO_HOURS * HOUR)
  return { photo: await savePhoto(picture, 'chat', userId, photoUntil), photoUntil }
}

/** What a page gets to know about a message's photo. Without an address it has expired, or was removed before that. */
export function photoOf(m: { photo: string | null; photoUntil: Date | null }) {
  if (!m.photoUntil) return null
  return { url: m.photoUntil.getTime() > Date.now() ? m.photo : null, until: m.photoUntil.toISOString() }
}
