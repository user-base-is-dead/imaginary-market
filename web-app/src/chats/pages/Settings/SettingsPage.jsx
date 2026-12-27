import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import styles from './SettingsPage.module.css'
import BackIcon from '../../components/Icons/BackIcon'
import { getThemeChoice, setThemeChoice } from '../../utils/theme'
import { getPrivacy, setPrivacy } from '../../api/users'
import Menu from '../../../components/Menu'
import ProfileCard from '../../../components/ProfileCard'
import { useProfileMenu } from '../../../lib/profileMenu'

const themes = [
    { id: 'system', label: 'Same as this device' },
    { id: 'light', label: 'Light' },
    { id: 'dark', label: 'Dark' },
]

function SubPage({ title, onBack, children }) {
    return (
        <div className={styles.page}>
            <div className={styles.subHeader}>
                <button className={styles.back} type="button" aria-label="Back" onClick={onBack}>
                    <BackIcon />
                </button>
                <span className={styles.subTitle}>{title}</span>
            </div>
            <div className={styles.group}>{children}</div>
        </div>
    )
}

function Appearance({ onBack }) {
    const [theme, setTheme] = useState(getThemeChoice)

    const chooseTheme = (choice) => {
        flushSync(() => setTheme(choice))
        setThemeChoice(choice)
    }

    return (
        <SubPage title="Appearance" onBack={onBack}>
            {themes.map((item) => (
                <label key={item.id} className={styles.option}>
                    <span className={styles.optionName}>{item.label}</span>
                    <input className={styles.radio} type="radio" name="chat-theme" checked={item.id === theme} onChange={() => chooseTheme(item.id)} />
                </label>
            ))}
        </SubPage>
    )
}

function Privacy({ onBack }) {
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

    return (
        <SubPage title="Privacy" onBack={onBack}>
            <label className={styles.option}>
                <span className={styles.optionName}>
                    Last seen and online
                    <span className={styles.optionHint}>People in chats see when you are online and when you were last here.</span>
                </span>
                <input
                    className={styles.switch}
                    type="checkbox"
                    checked={showLastSeen ?? true}
                    disabled={showLastSeen === null}
                    onChange={(e) => changeLastSeen(e.target.checked)}
                />
            </label>
        </SubPage>
    )
}

function SettingsPage() {
    const [view, setView] = useState('main')
    const groups = useProfileMenu(setView)
    const back = () => setView('main')

    if (view === 'appearance') return <Appearance onBack={back} />
    if (view === 'privacy') return <Privacy onBack={back} />
    return (
        <div className={`${styles.page} ${styles.shared}`}>
            <ProfileCard />
            <Menu groups={groups} label="Your profile" />
        </div>
    )
}

export default SettingsPage
