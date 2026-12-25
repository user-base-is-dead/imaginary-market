import { useState } from 'react'
import styles from './UserInfo.module.css'
import Avatar from '../Avatar/Avatar'
import InfoPanel from '../InfoPanel/InfoPanel'
import MuteIcon from '../Icons/MuteIcon'
import UnmuteIcon from '../Icons/UnmuteIcon'
import RestrictIcon from '../Icons/RestrictIcon'
import DeleteIcon from '../Icons/DeleteIcon'
import ProfileIcon from '../Icons/ProfileIcon'
import PeerStatus from '../PeerStatus/PeerStatus'
import { chatStyle } from '../../utils/chroma'

function UserInfo({ chat, typing, onClose, onToggleMute, onRestrict, onUnrestrict, onDelete, onOpenSite }) {
    const [copied, setCopied] = useState(null)
    const hidden = chat.peerDisabled || chat.peerDeleted

    const copy = async (key, value) => {
        try {
            await navigator.clipboard.writeText(value)
            setCopied(key)
            setTimeout(() => setCopied(null), 1500)
        } catch {
            setCopied(null)
        }
    }

    return (
        <InfoPanel title="User Info" style={chatStyle(chat)} onClose={onClose}>
            <div className={styles.hero}>
                <Avatar name={chat.name} photo={chat.photo} size={104} disabled={chat.peerDisabled} deleted={chat.peerDeleted} />
                <div className={chat.peerDisabled ? `${styles.name} ${styles.nameDisabled}` : chat.peerDeleted ? `${styles.name} ${styles.nameDeleted}` : styles.name}>{chat.name}</div>
                {!chat.peerDeleted && (
                    <div className={styles.status}>
                        <PeerStatus key={chat.id} chat={chat} typing={typing} centered />
                    </div>
                )}
            </div>
            <div className={styles.card}>
                {hidden ? (
                    <div className={styles.row}>
                        <span className={`${styles.value} ${styles.valueMuted}`}>{chat.peerDeleted ? 'Deleted user' : 'Disabled user'}</span>
                        <span className={styles.label}>Username</span>
                    </div>
                ) : (
                    <button className={styles.row} type="button" onClick={() => copy('username', `@${chat.username}`)}>
                        <span className={styles.value}>{copied === 'username' ? 'Copied' : `@${chat.username}`}</span>
                        <span className={styles.label}>Username</span>
                    </button>
                )}
                {!hidden && chat.peerBio && (
                    <div className={styles.row}>
                        <span className={styles.bio}>{chat.peerBio}</span>
                        <span className={styles.label}>Bio</span>
                    </div>
                )}
                <button className={styles.row} type="button" onClick={() => copy('id', chat.peerId)}>
                    <span className={styles.value}>{copied === 'id' ? 'Copied' : chat.peerId}</span>
                    <span className={styles.label}>ID</span>
                </button>
            </div>
            <div className={styles.card}>
                {!hidden && (
                    <button className={styles.action} type="button" onClick={() => onOpenSite(`/u/${chat.username}`)}>
                        <ProfileIcon />
                        Profile and stores
                    </button>
                )}
                <button className={styles.action} type="button" onClick={onToggleMute}>
                    {chat.muted ? <UnmuteIcon /> : <MuteIcon />}
                    {chat.muted ? 'Unmute' : 'Mute'}
                </button>
                {chat.status === 'active' && (
                    <button className={styles.action} type="button" onClick={onRestrict}>
                        <RestrictIcon />
                        Restrict
                    </button>
                )}
                {chat.status === 'restricted' && (
                    <button className={styles.action} type="button" onClick={onUnrestrict}>
                        <RestrictIcon />
                        Unrestrict
                    </button>
                )}
                <button className={`${styles.action} ${styles.danger}`} type="button" onClick={onDelete}>
                    <DeleteIcon />
                    Delete Chat
                </button>
            </div>
        </InfoPanel>
    )
}

export default UserInfo
