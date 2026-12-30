import { useState } from 'react'
import styles from './Avatar.module.css'
import DisabledUserIcon from '../Icons/DisabledUserIcon'
import DeletedUserIcon from '../Icons/DeletedUserIcon'
import OrderIcon from '../Icons/OrderIcon'
import PersonIcon from '../Icons/PersonIcon'

import { avatarTone as tone, avatarInitials as initials } from '../../../lib/avatarTone'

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

    const letters = initials(name || '')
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
