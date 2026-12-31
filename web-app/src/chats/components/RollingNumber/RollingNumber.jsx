import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import styles from './RollingNumber.module.css'

const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']
const ROLL = { duration: 550, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }

const at = (value) => `translateY(${-value * 10}%)`

function Digit({ from, to }) {
    const strip = useRef(null)
    const last = useRef(from)

    useLayoutEffect(() => {
        const before = last.current
        last.current = to
        if (before !== to) strip.current.animate([{ transform: at(before) }, { transform: at(to) }], ROLL)
    }, [to])

    return (
        <span className={styles.digit}>
            <span ref={strip} className={styles.strip} style={{ transform: at(to) }}>
                {digits.map((digit) => <span key={digit}>{digit}</span>)}
            </span>
        </span>
    )
}

/** Rolls the digits that change. At rest it is plain text: strips stop between two pixels, each at its own height, and the line looks uneven. */
function RollingNumber({ text }) {
    const [settled, setSettled] = useState(text)
    const rolling = settled !== text && !matchMedia('(prefers-reduced-motion: reduce)').matches

    useEffect(() => {
        if (settled === text) return
        const timer = setTimeout(() => setSettled(text), ROLL.duration + 30)
        return () => clearTimeout(timer)
    }, [text, settled])

    if (!rolling) return <span className={styles.number}><span className={styles.sign}>{text}</span></span>
    const chars = [...text]
    const old = [...settled]
    return (
        <span className={styles.number} aria-label={text}>
            {chars.map((char, index) => {
                const place = chars.length - index
                const to = digits.indexOf(char)
                const from = digits.indexOf(old[old.length - place])
                if (to < 0 || from < 0 || to === from) return <span key={`${place}s`} className={styles.sign} aria-hidden="true">{char}</span>
                return <Digit key={place} from={from} to={to} />
            })}
        </span>
    )
}

export default RollingNumber
