import { useEffect, useState } from 'react'
import styles from './WalletAppearancePage.module.css'
import TickIcon from '../../chats/components/Icons/TickIcon'
import DeleteIcon from '../../chats/components/Icons/DeleteIcon'
import ChevronIcon from '../../chats/components/Icons/ChevronIcon'
import rowStyles from './WalletDetailPage.module.css'
import ScreenHeader from '../components/ScreenHeader'
import { getStyleChoice, getThemeChoice, onThemeChoice, setStyleChoice, setThemeChoice } from '../../chats/utils/theme'

const inApp = Boolean(window.WalletHost)
const options = [
    { id: 'system', label: 'System', hint: 'Follows this device' },
    { id: 'light', label: 'Light', hint: 'Clean and bright' },
    { id: 'dark', label: 'Dark', hint: 'Easy on the eyes' },
]

const styleOptions = [
    { id: 'warm', label: 'Classic Warm', hint: 'Light waves, glass and bronze' },
    { id: 'slate', label: 'Studio Slate', hint: 'Porcelain & obsidian' },
]

function Preview({ tone, preset }) {
    const presetClass = preset ? ` ${styles[preset]}` : ''
    return (
        <span className={`${styles.preview} ${styles[tone]}${presetClass}`} aria-hidden="true">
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
    const [style, setStyle] = useState(() => (inApp ? (document.documentElement.dataset.style || 'warm') : getStyleChoice()))

    useEffect(() => {
        if (inApp) {
            const update = () => {
                setActive(document.documentElement.dataset.themeChoice)
                setStyle(document.documentElement.dataset.style || 'warm')
            }
            window.addEventListener('wallet-theme', update)
            return () => window.removeEventListener('wallet-theme', update)
        }
        return onThemeChoice(() => {
            setActive(getThemeChoice())
            setStyle(getStyleChoice())
        })
    }, [])

    const choose = (theme) => {
        if (inApp) window.WalletHost.chooseTheme(theme)
        else setThemeChoice(theme)
        setActive(theme)
    }

    const chooseStyle = (next) => {
        if (inApp) window.WalletHost.chooseStyle?.(next)
        else setStyleChoice(next)
        setStyle(next)
    }

    return (
        <div className={styles.page}>
            <ScreenHeader title="Settings" onBack={onBack} />
            <section className={styles.section} aria-label="Appearance">
                <div>
                    <h3 className={styles.title}>Appearance</h3>
                    <p className={styles.hint}>Choose light or dark mode and your theme across the app.</p>
                </div>
                <div>
                    <h4 className={styles.subTitle}>Mode</h4>
                </div>
                <div className={styles.options} role="radiogroup" aria-label="Mode">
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
                <div>
                    <h4 className={styles.subTitle}>Theme</h4>
                </div>
                <div className={`${styles.options} ${styles.styleOptions}`} role="radiogroup" aria-label="Theme">
                    {styleOptions.map(({ id, label, hint }) => (
                        <button key={id} className={style === id ? `${styles.option} ${styles.active}` : styles.option} type="button" role="radio" aria-checked={style === id} onClick={() => chooseStyle(id)}>
                            <span className={styles.both}>
                                <Preview tone="lightTone" preset={id === 'slate' ? 'slateLight' : 'warmLight'} />
                                <Preview tone="darkTone" preset={id === 'slate' ? 'slateDark' : 'warmDark'} />
                            </span>
                            <span className={styles.row}>
                                <span className={styles.text}>
                                    <span className={styles.label}>{label}</span>
                                    <span className={styles.hint}>{hint}</span>
                                </span>
                                <span className={styles.mark}>{style === id && <TickIcon />}</span>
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
