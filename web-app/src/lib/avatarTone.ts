const TONES = ['#A8522C', '#8A6A1F', '#5E6B33', '#2F6B4A', '#7A4A5E', '#6B5344', '#8C3F36', '#56524A']

/** Deterministic avatar background tone matching Chats (`Avatar.jsx`). */
export function avatarTone(name: string): string {
  name = name.trim()
  let hash = 0
  for (let i = 0; i < (name || '').length; i++) {
    hash = (Math.imul(hash, 31) + name.charCodeAt(i)) | 0
  }
  return TONES[((hash % TONES.length) + TONES.length) % TONES.length]!
}

export function avatarInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => String.fromCodePoint(word.codePointAt(0)!))
    .join('')
    .toUpperCase()
}
