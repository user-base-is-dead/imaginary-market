/*
 * Makes a photo small on the device it is on, before it is sent: the upload takes a moment instead of a minute, and the
 * server only has to check it, and a big photo from a phone gets under the 1 MB the server takes. This sets no limit: the server
 * has its own and trusts nothing from here. The sizes are the ones of KINDS in market-backend/src/lib/photos.ts. The server makes anything
 * that doesn't fit them small itself, so a browser that can't do this still works.
 */
const KINDS = {
  product: { width: 1200, height: 1200, crop: false, kb: 500 },
  avatar: { width: 320, height: 320, crop: true, kb: 80 },
  cover: { width: 1600, height: 500, crop: true, kb: 500 },
  banner: { width: 2000, height: 2000, crop: false, kb: 900 },
  chat: { width: 2400, height: 2400, crop: false, kb: 900 },
}
const QUALITY = 0.84

function draw(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const c = canvas.getContext('2d')!
  c.imageSmoothingQuality = 'high'
  paint(c)
  return { canvas, c }
}

/** Some privacy settings hand out noise instead of what was drawn. */
let honest: boolean | undefined
function canvasIsHonest() {
  if (honest === undefined) {
    const { c } = draw(8, 8, (c) => {
      c.fillStyle = 'rgb(200, 100, 50)'
      c.fillRect(0, 0, 8, 8)
    })
    const seen = c.getImageData(0, 0, 8, 8).data
    honest = seen.every((v, i) => Math.abs(v - [200, 100, 50, 255][i % 4]) <= 2)
  }
  return honest
}

const solid = (c: CanvasRenderingContext2D) => {
  const { data } = c.getImageData(0, 0, c.canvas.width, c.canvas.height)
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return false
  return true
}

export async function shrink(file: File, kind: keyof typeof KINDS): Promise<File> {
  const { width, height, crop, kb } = KINDS[kind]
  try {
    if (!canvasIsHonest()) return file
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
    try {
      const full = crop ? Math.max(width / image.width, height / image.height) : Math.min(1, width / image.width, height / image.height)
      // Like the server: one that is too heavy gets smaller, never blurrier.
      for (let scale = full; scale > full / 8; scale *= 0.85) {
        const w = Math.max(1, Math.round(image.width * scale))
        const h = Math.max(1, Math.round(image.height * scale))
        const { canvas, c } = draw(crop ? width : w, crop ? height : h, (c) => c.drawImage(image, (c.canvas.width - w) / 2, (c.canvas.height - h) / 2, w, h))
        const as = (type: string, quality: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))
        const blob = await as('image/webp', QUALITY)
        if (blob?.type === 'image/webp') {
          if (crop || blob.size <= kb * 1024) return new File([blob], 'photo.webp', { type: 'image/webp' })
          continue
        }
        // Safari can't write WebP and answers with a PNG. The server makes the WebP then, so it gets a very good JPEG, or the
        // PNG if the picture is see-through somewhere.
        const other = solid(c) ? await as('image/jpeg', 0.92) : blob
        if (!other || (file.size <= other.size && file.size <= 900 * 1024)) return file
        if (other.size <= 900 * 1024) return new File([other], other.type === 'image/png' ? 'photo.png' : 'photo.jpg', { type: other.type })
        if (crop) break
      }
      return file
    } finally {
      image.close()
    }
  } catch {
    return file // the server says what is wrong with it
  }
}
