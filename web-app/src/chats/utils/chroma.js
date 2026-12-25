const neutral = '#7C7A84'

export function chatStyle(chat) {
    return chat.peerDisabled || chat.peerDeleted ? { '--chroma': neutral } : undefined
}
