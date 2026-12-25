import { useState } from 'react'
import styles from './Avatar.module.css'
import DisabledUserIcon from '../Icons/DisabledUserIcon'
import DeletedUserIcon from '../Icons/DeletedUserIcon'
import OrderIcon from '../Icons/OrderIcon'
import PersonIcon from '../Icons/PersonIcon'

const tones = ['#A8522C', '#8A6A1F', '#5E6B33', '#2F6B4A', '#7A4A5E', '#6B5344', '#8C3F36', '#56524A']

function initials(name) {
    const words = (name || '').trim().split(/\s+/).filter(Boolean)
    return words.slice(0, 2).map((word) => String.fromCodePoint(word.codePointAt(0))).join('').toUpperCase()
}

function tone(name) {
    let hash = 0
    for (let i = 0; i < (name || '').length; i++) hash = (Math.imul(hash, 31) + name.charCodeAt(i)) | 0
    return tones[((hash % tones.length) + tones.length) % tones.length]
}

const LOGO = '/im.png'

function Avatar({ name, photo, size = 54, disabled, deleted, order, morphTarget }) {
    const [broken, setBroken] = useState(null)
    const marks = { 'data-avatar': '', 'data-morph-target': morphTarget ? '' : undefined }

    if (deleted) {
        return (
            <div className={`${styles.avatar} ${styles.disabled}`} style={{ width: size, height: size }} aria-label="Deleted account" {...marks}>
                <DeletedUserIcon />
            </div>
        )
    }

    if (disabled) {
        return (
            <div className={`${styles.avatar} ${styles.disabled}`} style={{ width: size, height: size }} aria-label="Disabled account" {...marks}>
                <DisabledUserIcon />
            </div>
        )
    }

    if (order) {
        return (
            <div className={`${styles.avatar} ${styles.blank}`} style={{ width: size, height: size }} aria-label="Order" {...marks}>
                <OrderIcon size={Math.round(size * 0.48)} />
            </div>
        )
    }

    const letters = initials(name)
    const shown = photo && photo !== broken

    if (shown || !letters) {
        return (
            <div className={`${styles.avatar} ${styles.blank}`} style={{ width: size, height: size }} aria-label={name} {...marks}>
                {shown ? <img className={photo === LOGO ? styles.logo : undefined} src={photo} alt="" draggable="false" onError={() => setBroken(photo)} /> : <PersonIcon />}
            </div>
        )
    }

    return (
        <div
            className={styles.avatar}
            style={{ width: size, height: size, fontSize: size * (letters.length > 1 ? 0.38 : 0.44), background: tone(name.trim()) }}
            aria-label={name}
            {...marks}
        >
            {letters}
        </div>
    )
}

export default Avatar
