import styles from './Spinner.module.css'

/** The one ring of the whole site and app. With `progress` (0 to 1) it stands still and shows that much of itself. */
function Spinner({ size = 20, label = 'Loading', progress }) {
    const still = progress !== undefined
    return (
        <svg className={still ? styles.still : styles.spinner} width={size} height={size} viewBox="0 0 48 48" role="status" aria-label={label}>
            <circle cx="24" cy="24" r="19.5" fill="none" strokeWidth={size >= 28 ? 4.8 : 5.4} strokeLinecap="round" style={still ? { strokeDasharray: `${progress * 98} 150` } : undefined} />
        </svg>
    )
}

export default Spinner
