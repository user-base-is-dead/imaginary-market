import styles from './WalletRow.module.css'
import { WalletIcon } from './WalletIcons'
import { WordBone } from '../../chats/components/Skeleton/Skeleton'

function WalletRow({ wallet, total, active, onOpen }) {
    return (
        <button className={active ? `${styles.row} ${styles.active}` : styles.row} type="button" aria-current={active ? 'true' : undefined} onClick={onOpen}>
            <span className={active ? styles.icon + ' ci-plain' : styles.icon}><WalletIcon /></span>
            <span className={styles.text}>
                <span className={styles.name}>{wallet.name}</span>
                {wallet.note && <span className={styles.hint}>{wallet.note}</span>}
            </span>
            <span className={styles.amounts}>{total ?? <WordBone />}</span>
        </button>
    )
}

export default WalletRow
