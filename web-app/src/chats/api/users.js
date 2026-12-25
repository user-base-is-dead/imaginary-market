import { authorized } from './client'

export function currentUser() {
    return authorized('/users/me')
}

export function saveBio(bio) {
    return authorized('/users/me', { method: 'PATCH', body: { bio } })
}

export function getPrivacy() {
    return authorized('/users/me/privacy')
}

export function setPrivacy(showLastSeen) {
    return authorized('/users/me/privacy', { method: 'PATCH', body: { showLastSeen } })
}
