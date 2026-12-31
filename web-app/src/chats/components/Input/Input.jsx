import { useState } from 'react'
import EyeIcon from '../Icons/EyeIcon'
import styles from './Input.module.css'

function Input({label, type = 'text', value, onChange, maxLength}){
    const [shown, setShown] = useState(false)
    const secret = type === 'password'
    return(
        <div className={secret ? `${styles.field} ${styles.secret}` : styles.field}>
            <input className={styles.input} type={secret && shown ? 'text' : type} value={value} onChange={onChange} maxLength={maxLength} placeholder=" " {...(secret && { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false })}/>
            <label className={styles.label}>{label}</label>
            {secret && (
                <button className={styles.eye} type="button" aria-label={shown ? 'Hide password' : 'Show password'} onMouseDown={(event) => event.preventDefault()} onClick={() => setShown(!shown)}>
                    <EyeIcon size={20} off={shown} />
                </button>
            )}
        </div>
    )
}

export default Input
