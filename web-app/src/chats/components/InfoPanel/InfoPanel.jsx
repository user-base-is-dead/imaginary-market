import { useState } from 'react'
import styles from '../UserInfo/UserInfo.module.css'
import BackIcon from '../Icons/BackIcon'
import CloseIcon from '../Icons/CloseIcon'

const COVER_PASSED = 98

function InfoPanel({ title, style, onClose, children }) {
    const [solid, setSolid] = useState(false)

    return (
        <aside className={styles.panel} style={style}>
            <div className={solid ? `${styles.top} ${styles.solid}` : styles.top}>
                <button className={styles.back} type="button" aria-label="Back" onClick={onClose}>
                    <BackIcon />
                </button>
                <span className={styles.title}>{title}</span>
                <button className={styles.close} type="button" aria-label="Close" onClick={onClose}>
                    <CloseIcon />
                </button>
            </div>
            <div className={styles.body} onScroll={(e) => setSolid(e.currentTarget.scrollTop >= COVER_PASSED)}>
                {children}
            </div>
        </aside>
    )
}

export default InfoPanel
