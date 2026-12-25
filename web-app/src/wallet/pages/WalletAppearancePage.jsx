import { useEffect, useState } from 'react'
import styles from './WalletAppearancePage.module.css'
import TickIcon from '../../chats/components/Icons/TickIcon'
import DeleteIcon from '../../chats/components/Icons/DeleteIcon'
import ChevronIcon from '../../chats/components/Icons/ChevronIcon'
import rowStyles from './WalletDetailPage.module.css'
import ScreenHeader from '../components/ScreenHeader'
import { getThemeChoice, setThemeChoice } from '../../chats/utils/theme'

const inApp = Boolean(window.WalletHost)
const options = [
    { id: 'system', label: 'System', hint: 'Follows this device' },
    { id: 'light', label: 'Light', hint: 'Warm and bright' },
    { id: 'dark', label: 'Dark', hint: 'Easy on the eyes' },
]

function Preview({ tone }) {
    return (
        <span className={`${styles.preview} ${styles[tone]}`} aria-hidden="true">
            <span className={styles.rail}><i /><i /><i /></span>
            <span className={styles.sheet}>
                <span className={styles.hero}><b /><em /></span>
                <i /><i /><i />
            </span>
        </span>
    )
}

export default function WalletAppearancePage({ onBack, deletedCount, onOpenDeleted }) {
    const [active, setActive] = useState(() => (inApp ? document.documentElement.dataset.themeChoice : getThemeChoice()))

    useEffect(() => {
        if (!inApp) return
        const update = () => setActive(document.documentElement.dataset.themeChoice)
        window.addEventListener('wallet-theme', update)
        return () => window.removeEventListener('wallet-theme', update)
    }, [])

    const choose = (theme) => {
        if (inApp) window.WalletHost.chooseTheme(theme)
        else setThemeChoice(theme)
        setActive(theme)
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title="Settings" onBack={onBack} />
            <section className={styles.section} aria-label="Appearance">
                <div>
                    <h3 className={styles.title}>Appearance</h3>
                    <p className={styles.hint}>Choose how chats and the wallet look on this device.</p>
                </div>
                <div className={styles.options} role="radiogroup" aria-label="Appearance">
                    {options.map(({ id, label, hint }) => (
                        <button key={id} className={active === id ? `${styles.option} ${styles.active}` : styles.option} type="button" role="radio" aria-checked={active === id} onClick={() => choose(id)}>
                            {id === 'system'
                                ? <span className={styles.both}><Preview tone="lightTone" /><Preview tone="darkTone" /></span>
                                : <Preview tone={id === 'dark' ? 'darkTone' : 'lightTone'} />}
                            <span className={styles.row}>
                                <span className={styles.text}>
                                    <span className={styles.label}>{label}</span>
                                    <span className={styles.hint}>{hint}</span>
                                </span>
                                <span className={styles.mark}>{active === id && <TickIcon />}</span>
                            </span>
                        </button>
                    ))}
                </div>
            </section>
            <section className={styles.section} aria-label="Wallets">
                <div>
                    <h3 className={styles.title}>Wallets</h3>
                    <p className={styles.hint}>Deleted wallets keep their coins. Open one to send, receive or restore it.</p>
                </div>
                <div className={rowStyles.group}>
                    <button className={rowStyles.row} type="button" data-tone="red" onClick={onOpenDeleted}>
                        <DeleteIcon />
                        <span className={styles.rowText}>Deleted wallets</span>
                        <span className={styles.rowEnd}>{deletedCount > 0 && <span className={styles.count}>{deletedCount}</span>}<ChevronIcon /></span>
                    </button>
                </div>
            </section>
        </div>
    )
}
