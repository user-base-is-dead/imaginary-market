import styles from './Spinner.module.css'

function Spinner({ size = 20, label = 'Loading' }) {
    return (
        <svg className={styles.spinner} width={size} height={size} viewBox="0 0 48 48" role="status" aria-label={label}>
            <circle cx="24" cy="24" r="19.5" fill="none" strokeWidth={size >= 28 ? 4.8 : 5.4} strokeLinecap="round" />
        </svg>
    )
}

export function LoadingSpinner({ size = 40 }) {
    return <div className={styles.centered}><Spinner size={size} /></div>
}

export default Spinner
