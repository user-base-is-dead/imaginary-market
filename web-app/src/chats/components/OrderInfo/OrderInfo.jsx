import { useEffect, useState } from 'react'
import styles from '../UserInfo/UserInfo.module.css'
import own from '../RoomInfo/RoomInfo.module.css'
import Avatar from '../Avatar/Avatar'
import InfoPanel from '../InfoPanel/InfoPanel'
import MuteIcon from '../Icons/MuteIcon'
import OrderIcon from '../Icons/OrderIcon'
import UnmuteIcon from '../Icons/UnmuteIcon'
import { listMembers } from '../../api/rooms'

const nameOf = (member) => (member.deleted ? 'Deleted Account' : member.displayName)

async function loadOrder(itemId) {
    const response = await fetch(`/api/orders/items/${itemId}`, { credentials: 'same-origin' })
    if (!response.ok) throw new Error('Order not found')
    return response.json()
}

function OrderInfo({ chat, userId, onClose, onToggleMute, onOpenSite }) {
    const [order, setOrder] = useState(null)
    const [members, setMembers] = useState([])

    useEffect(() => {
        let active = true
        loadOrder(chat.orderItemId).then((next) => active && setOrder(next)).catch(() => {})
        listMembers(chat.id, 0).then((list) => active && setMembers(list)).catch(() => {})
        return () => {
            active = false
        }
    }, [chat.id, chat.orderItemId])

    const roleOf = (member) => {
        if (!order) return ''
        return (order.side === 'buyer') === (member.id === userId) ? 'Buyer' : 'Seller'
    }

    return (
        <InfoPanel title="Order Info" onClose={onClose}>
            <div className={styles.hero}>
                <Avatar name={chat.name} order size={104} />
                <div className={styles.name}>{chat.name}</div>
                {order && <div className={styles.status}>Order {order.code}</div>}
            </div>
            <div className={styles.card}>
                <div className={styles.row}>
                    <span className={styles.bio}>{chat.about}</span>
                    <span className={styles.label}>About this chat</span>
                </div>
            </div>
            <div className={styles.card}>
                {order && (
                    <button className={styles.action} type="button" onClick={() => onOpenSite(order.link)}>
                        <OrderIcon size={20} />
                        Open order
                    </button>
                )}
                <button className={styles.action} type="button" onClick={onToggleMute}>
                    {chat.muted ? <UnmuteIcon /> : <MuteIcon />}
                    {chat.muted ? 'Unmute' : 'Mute'}
                </button>
            </div>
            <div className={styles.card}>
                <div className={own.cardTitle}>In this chat</div>
                {members.map((member) => (
                    <button key={member.id} className={own.member} type="button" disabled={member.deleted} onClick={() => onOpenSite(`/u/${member.username}`)}>
                        <Avatar name={nameOf(member)} photo={member.photo} size={40} disabled={member.disabled} deleted={member.deleted} />
                        <span className={own.memberText}>
                            <span className={own.memberName}>{nameOf(member)}{member.id === userId ? ' (You)' : ''}</span>
                        </span>
                        {roleOf(member) && <span className={own.role}>{roleOf(member)}</span>}
                    </button>
                ))}
                <div className={own.member}>
                    <Avatar name="Imaginary Market" photo="/im.png" size={40} />
                    <span className={own.memberText}>
                        <span className={own.memberName}>Imaginary Market</span>
                        <span className={styles.label}>The team can read this chat and answer</span>
                    </span>
                </div>
            </div>
        </InfoPanel>
    )
}

export default OrderInfo
