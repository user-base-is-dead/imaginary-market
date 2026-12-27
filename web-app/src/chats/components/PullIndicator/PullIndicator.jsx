import Spinner from '../Spinner/Spinner'
import './PullIndicator.css'

const FULL = 56

/** The ring that comes down with the finger: it closes while pulling, and turns while refreshing. */
export default function PullIndicator({ refreshing, distance, top }) {
    if (!refreshing && distance <= 0) return null
    const progress = Math.min(1, distance / FULL)
    return (
        <div className="pullRefreshIndicator" aria-hidden={!refreshing} style={{ top, marginTop: refreshing ? 16 : distance * 0.8 - 24, opacity: refreshing ? 1 : 0.3 + progress * 0.7 }}>
            <Spinner size={22} label="Refreshing" progress={refreshing ? undefined : progress} />
        </div>
    )
}
