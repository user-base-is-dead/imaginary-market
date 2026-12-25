import styles from './EmptyState.module.css'

function EmptyState({ icon, title, hint, top = false }) {
    return (
        <div className={top ? `${styles.empty} ${styles.top}` : styles.empty}>
            <span className={styles.icon} aria-hidden="true">{icon}</span>
            <span className={styles.title}>{title}</span>
            {hint && <span className={styles.hint}>{hint}</span>}
        </div>
    )
}

export default EmptyState
