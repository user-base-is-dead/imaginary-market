import { useEffect, useState } from 'react'
import styles from './SettingsPage.module.css'
import Avatar from '../../components/Avatar/Avatar'
import ChevronIcon from '../../components/Icons/ChevronIcon'
import EditIcon from '../../components/Icons/EditIcon'
import BackIcon from '../../components/Icons/BackIcon'
import EyeIcon from '../../components/Icons/EyeIcon'
import LockIcon from '../../components/Icons/LockIcon'
import { BioIcon, IdIcon, SignOutIcon, UsernameIcon } from '../../components/Icons/SettingIcons'
import { getThemeChoice, setThemeChoice } from '../../utils/theme'
import { flushSync } from 'react-dom'
import { getPrivacy, setPrivacy } from '../../api/users'
import ProfileSettings from './ProfileSettings'

const themes = [
    { id: 'system', label: 'System' },
    { id: 'dark', label: 'Dark' },
    { id: 'light', label: 'Light' },
]

function SettingsPage({ user, onLogout, onUserChange, onOpenSite }) {
    const [view, setView] = useState('main')
    const [copied, setCopied] = useState(null)
    const [theme, setTheme] = useState(getThemeChoice)
    const [showLastSeen, setShowLastSeen] = useState(null)

    useEffect(() => {
        let active = true
        getPrivacy()
            .then((privacy) => active && setShowLastSeen(privacy.showLastSeen))
            .catch(() => active && setShowLastSeen(true))
        return () => {
            active = false
        }
    }, [])

    const changeLastSeen = async (next) => {
        const before = showLastSeen
        setShowLastSeen(next)
        try {
            const saved = await setPrivacy(next)
            setShowLastSeen(saved.showLastSeen)
        } catch {
            setShowLastSeen(before)
        }
    }

    const chooseTheme = (choice) => {
        if (choice === theme) return
        flushSync(() => setTheme(choice))
        setThemeChoice(choice)
    }

    const copy = async (key, value) => {
        try {
            await navigator.clipboard.writeText(value)
            setCopied(key)
            setTimeout(() => setCopied(null), 1500)
        } catch {
            setCopied(null)
        }
    }

    if (view === 'profile') {
        return <ProfileSettings user={user} onBack={() => setView('main')} onSaved={onUserChange} onOpenSite={onOpenSite} />
    }

    const subPage = (title, content) => (
        <div className={styles.page}>
            <div className={styles.subHeader}>
                <button className={styles.back} type="button" aria-label="Back" onClick={() => setView('main')}>
                    <BackIcon />
                </button>
                <span className={styles.subTitle}>{title}</span>
            </div>
            {content}
        </div>
    )

    if (view === 'privacy') {
        return subPage('Privacy', (
            <div className={styles.group}>
                <span className={styles.groupTitle}>Last seen and online</span>
                <label className={styles.switchRow}>
                    <span className={styles.rowText}>
                        <span className={styles.rowLabel}>Show my last seen and online</span>
                        <span className={styles.rowHint}>When on, people can see when you are online and when you were last active</span>
                    </span>
                    <input
                        className={styles.switch}
                        type="checkbox"
                        checked={showLastSeen ?? true}
                        disabled={showLastSeen === null}
                        onChange={(e) => changeLastSeen(e.target.checked)}
                    />
                </label>
            </div>
        ))
    }

    return (
        <div className={styles.page}>
            <div className={styles.hero}>
                <span className={styles.cover} />
                <button className={styles.heroEdit} type="button" onClick={() => setView('profile')}>
                    <EditIcon />
                    Edit
                </button>
                <Avatar name={user.displayName || user.username} photo={user.photo} size={76} />
                <span className={styles.heroName}>{user.displayName}</span>
                <span className={styles.heroStatus}>online</span>
            </div>

            <div className={styles.group}>
                <button className={styles.row} type="button" onClick={() => copy('username', `@${user.username}`)}>
                    <span className={styles.icon}><UsernameIcon /></span>
                    <span className={styles.rowText}>
                        <span className={styles.rowLabel}>{copied === 'username' ? 'Copied' : `@${user.username}`}</span>
                        <span className={styles.rowHint}>Your username. Click to copy</span>
                    </span>
                </button>
                {user.bio && (
                    <button className={styles.row} type="button" onClick={() => copy('bio', user.bio)}>
                        <span className={styles.icon}><BioIcon /></span>
                        <span className={styles.rowText}>
                            <span className={`${styles.rowLabel} ${styles.rowWrap}`}>{copied === 'bio' ? 'Copied' : user.bio}</span>
                            <span className={styles.rowHint}>Your bio. Click to copy</span>
                        </span>
                    </button>
                )}
                <button className={styles.row} type="button" onClick={() => copy('id', user.id)}>
                    <span className={styles.icon}><IdIcon /></span>
                    <span className={styles.rowText}>
                        <span className={styles.rowLabel}>{copied === 'id' ? 'Copied' : user.id}</span>
                        <span className={styles.rowHint}>Your account ID. Click to copy</span>
                    </span>
                </button>
            </div>

            <div className={styles.group}>
                <span className={styles.groupTitle}>Appearance</span>
                <span className={styles.groupHint}>Pick light or dark, or follow your device</span>
                <div className={styles.themes}>
                    {themes.map((item) => (
                        <button
                            key={item.id}
                            className={item.id === theme ? `${styles.themeOption} ${styles.themeActive}` : styles.themeOption}
                            type="button"
                            aria-pressed={item.id === theme}
                            onClick={() => chooseTheme(item.id)}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            </div>

            <div className={styles.group}>
                <button className={styles.row} type="button" onClick={() => setView('privacy')}>
                    <span className={styles.icon}><EyeIcon /></span>
                    <span className={styles.rowText}>
                        <span className={styles.rowLabel}>Privacy</span>
                        <span className={styles.rowHint}>Who sees when you were last here</span>
                    </span>
                    <span className={styles.chevron}><ChevronIcon /></span>
                </button>
                <button className={styles.row} type="button" onClick={() => onOpenSite('/profile/security')}>
                    <span className={styles.icon}><LockIcon /></span>
                    <span className={styles.rowText}>
                        <span className={styles.rowLabel}>Security</span>
                        <span className={styles.rowHint}>Password, signed-in devices, delete account</span>
                    </span>
                    <span className={styles.chevron}><ChevronIcon /></span>
                </button>
            </div>

            <div className={styles.group}>
                <button className={`${styles.row} ${styles.logout}`} type="button" onClick={onLogout}>
                    <span className={`${styles.icon} ${styles.iconRed}`}><SignOutIcon /></span>
                    <span className={styles.rowText}>
                        <span className={styles.rowLabel}>Log Out</span>
                        <span className={styles.rowHint}>Sign out of Imaginary Market</span>
                    </span>
                </button>
            </div>
        </div>
    )
}

export default SettingsPage
