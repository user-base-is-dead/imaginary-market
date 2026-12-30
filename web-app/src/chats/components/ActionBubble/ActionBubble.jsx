import { useEffect, useRef, useState } from 'react'
import styles from './ActionBubble.module.css'
import EditIcon from '../Icons/EditIcon'
import CloseIcon from '../Icons/CloseIcon'
import GroupsIcon from '../Icons/GroupsIcon'
import ChannelsIcon from '../Icons/ChannelsIcon'
import { UsernameIcon } from '../Icons/SettingIcons'

const createActions = [
    { id: 'new-group', label: 'New Group', Icon: GroupsIcon, hideOn: 'channels' },
    { id: 'new-channel', label: 'New Channel', Icon: ChannelsIcon, hideOn: 'groups' },
]

const findActions = {
    chats: { id: 'contacts', label: 'Find people', Icon: UsernameIcon },
    groups: { id: 'groups', label: 'Find groups', Icon: GroupsIcon },
    channels: { id: 'channels', label: 'Find channels', Icon: ChannelsIcon },
}

function ActionBubble({ tab = 'chats', onSelect }) {
    const [open, setOpen] = useState(false)
    const wrapRef = useRef(null)

    useEffect(() => {
        if (!open) return
        const handlePointer = (e) => {
            if (!wrapRef.current.contains(e.target)) setOpen(false)
        }
        const handleKeyDown = (e) => {
            if (e.key !== 'Escape') return
            e.stopPropagation()
            setOpen(false)
        }
        document.addEventListener('pointerdown', handlePointer)
        window.addEventListener('keydown', handleKeyDown, true)
        return () => {
            document.removeEventListener('pointerdown', handlePointer)
            window.removeEventListener('keydown', handleKeyDown, true)
        }
    }, [open])

    const choose = (id) => {
        setOpen(false)
        onSelect(id)
    }

    const find = findActions[tab] || findActions.chats
    const items = createActions.filter((action) => action.hideOn !== tab)

    const renderItem = ({ id, label, Icon }) => (
        <button key={id} className={styles.item} type="button" role="menuitem" onClick={() => choose(id)}>
            <span className={styles.itemIcon}><Icon /></span>
            {label}
        </button>
    )

    return (
        <div className={styles.wrap} ref={wrapRef}>
            {open && (
                <div className={styles.menu} role="menu">
                    <span className={styles.heading} role="presentation">Find</span>
                    {renderItem(find)}
                    <span className={styles.divider} role="presentation" />
                    <span className={styles.heading} role="presentation">Create</span>
                    {items.map(renderItem)}
                </div>
            )}
            <button
                className={styles.button + ' ci-plain'}
                type="button"
                aria-label="Find or create"
                title="Find or create"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
            >
                {open ? <CloseIcon /> : <EditIcon />}
            </button>
        </div>
    )
}

export default ActionBubble
