import ResendIcon from '../Icons/ResendIcon'
import Spinner from '../Spinner/Spinner'

export default function PullIndicator({ refreshing, distance, top }) {
    if (!refreshing && distance <= 0) return null
    const progress = Math.min(1, distance / 56)
    return (
        <div className="pullRefreshIndicator" aria-hidden={!refreshing} style={{ top, marginTop: refreshing ? 16 : distance * 0.8 - 24, opacity: refreshing ? 1 : 0.3 + progress * 0.7 }}>
            {refreshing ? <Spinner size={22} label="Refreshing" /> : <span style={{ display: 'grid', transform: `rotate(${progress * 270}deg)` }}><ResendIcon /></span>}
        </div>
    )
}
