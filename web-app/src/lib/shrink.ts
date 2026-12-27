/*
 * Makes a photo small on the device it is on, before it is sent: the upload takes a moment instead of a minute, and the
 * server only has to check it. The sizes are the ones of KINDS in market-backend/src/lib/photos.ts. The server makes anything
 * that doesn't fit them small itself, so a browser that can't do this still works.
 */
const KINDS = {
  product: { width: 1200, height: 1200, crop: false, kb: 170 },
  avatar: { width: 320, height: 320, crop: true, kb: 30 },
  cover: { width: 1600, height: 500, crop: true, kb: 160 },
  banner: { width: 2000, height: 2000, crop: false, kb: 300 },
  chat: { width: 1280, height: 1280, crop: false, kb: 140 },
}
const QUALITY = [0.84, 0.78, 0.72, 0.66]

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

export async function shrink(file: File, kind: keyof typeof KINDS): Promise<File> {
  const { width, height, crop, kb } = KINDS[kind]
  try {
    if (!canvasIsHonest()) return file
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
    try {
      const scale = crop ? Math.max(width / image.width, height / image.height) : Math.min(1, width / image.width, height / image.height)
      const w = Math.max(1, Math.round(image.width * scale))
      const h = Math.max(1, Math.round(image.height * scale))
      const { canvas } = draw(crop ? width : w, crop ? height : h, (c) => c.drawImage(image, (c.canvas.width - w) / 2, (c.canvas.height - h) / 2, w, h))
      const as = (type: string, quality: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))
      for (const quality of QUALITY) {
        const blob = await as('image/webp', quality)
        // Safari can't write WebP and answers with a PNG. A JPEG of the right size is still quick to finish for the server.
        if (blob?.type !== 'image/webp') {
          const jpeg = file.type === 'image/jpeg' ? await as('image/jpeg', 0.9) : null
          return jpeg && jpeg.size < file.size ? new File([jpeg], 'photo.jpg', { type: 'image/jpeg' }) : file
        }
        if (blob.size <= kb * 1024) return new File([blob], 'photo.webp', { type: 'image/webp' })
      }
      return file
    } finally {
      image.close()
    }
  } catch {
    return file // the server says what is wrong with it
  }
}
