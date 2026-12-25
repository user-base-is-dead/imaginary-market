import { useState } from 'react'
import styles from './SettingsPage.module.css'
import Avatar from '../../components/Avatar/Avatar'
import BackIcon from '../../components/Icons/BackIcon'
import ChevronIcon from '../../components/Icons/ChevronIcon'
import ProfileIcon from '../../components/Icons/ProfileIcon'
import Input from '../../components/Input/Input'
import Spinner from '../../components/Spinner/Spinner'
import { saveBio } from '../../api/users'

const BIO_LIMIT = 140

function ProfileSettings({ user, onBack, onSaved, onOpenSite }) {
    const [bio, setBio] = useState(user.bio ?? '')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [saved, setSaved] = useState(false)
    const [copied, setCopied] = useState(false)

    const copyId = async () => {
        try {
            await navigator.clipboard.writeText(user.id)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
        } catch {
            setCopied(false)
        }
    }

    const changed = bio.trim() !== (user.bio ?? '')

    const handleSubmit = async (e) => {
        e.preventDefault()
        if (!changed || saving) return
        setError('')
        setSaving(true)
        try {
            const updated = await saveBio(bio.trim())
            onSaved(updated)
            setBio(updated.bio)
            setSaved(true)
        } catch (err) {
            setError(err.message)
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className={styles.page}>
            <div className={styles.subHeader}>
                <button className={styles.back} type="button" aria-label="Back" onClick={onBack}>
                    <BackIcon />
                </button>
                <span className={styles.subTitle}>Profile</span>
            </div>

            <div className={styles.profileHero}>
                <Avatar name={user.displayName || user.username} photo={user.photo} size={88} />
                <span className={styles.profileHint}>@{user.username}</span>
                <button className={styles.idChip} type="button" onClick={copyId}>
                    {copied ? 'Copied' : `ID: ${user.id}`}
                </button>
            </div>

            <div className={styles.group}>
                <button className={styles.row} type="button" onClick={() => onOpenSite('/profile/details')}>
                    <span className={styles.icon}><ProfileIcon /></span>
                    <span className={styles.rowText}>
                        <span className={styles.rowLabel}>Username and picture</span>
                        <span className={styles.rowHint}>The same in chats and in the market</span>
                    </span>
                    <span className={styles.chevron}><ChevronIcon /></span>
                </button>
            </div>

            <form className={styles.form} onSubmit={handleSubmit}>
                <Input label="Bio" value={bio} maxLength={BIO_LIMIT} onChange={(e) => { setBio(e.target.value); setSaved(false) }} />
                <span className={styles.counter}>{[...bio].length}/{BIO_LIMIT}</span>
                {error && <p className={styles.error}>{error}</p>}
                {saved && !changed && <p className={styles.success}>Bio saved</p>}
                <button className={styles.primary} type="submit" disabled={!changed || saving}>
                    {saving ? <Spinner size={20} /> : 'Save'}
                </button>
            </form>
        </div>
    )
}

export default ProfileSettings
