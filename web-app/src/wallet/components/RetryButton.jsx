import { useState } from 'react'
import styles from './RetryButton.module.css'
import Spinner from '../../chats/components/Spinner/Spinner'

const SHOWN = 700

function RetryButton({ onRetry }) {
    const [busy, setBusy] = useState(false)

    const retry = async () => {
        setBusy(true)
        await new Promise((done) => setTimeout(done, SHOWN))
        try {
            await onRetry()
        } finally {
            setBusy(false)
        }
    }

    return (
        <button className={styles.retry} type="button" data-filled disabled={busy} aria-busy={busy} onClick={retry}>
            <span className={busy ? styles.hidden : undefined}>Try again</span>
            {busy && <span className={styles.ring}><Spinner size={20} /></span>}
        </button>
    )
}

export default RetryButton
