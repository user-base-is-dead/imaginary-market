import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import styles from './WalletListPage.module.css'
import SettingsIcon from '../../chats/components/Icons/SettingsIcon'
import PlusIcon from '../../chats/components/Icons/PlusIcon'
import DeleteIcon from '../../chats/components/Icons/DeleteIcon'
import BackIcon from '../../chats/components/Icons/BackIcon'
import EmptyArt from '../../components/art/EmptyArt'
import AddOptions from '../components/AddOptions'
import WalletRow from '../components/WalletRow'

const SLIDE = { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
const SCROLL_EDGE = 26

function useRowSlide(rows, order) {
    const places = useRef(new Map())
    const droppedOrder = useRef(null)
    useLayoutEffect(() => {
        const list = rows.current
        if (!list) return
        const nodes = [...list.querySelectorAll('[data-wallet-row]')]
        const before = places.current
        places.current = new Map(nodes.map((node) => [node.dataset.walletRow, node.offsetTop]))
        const skip = droppedOrder.current === order
        droppedOrder.current = null
        if (skip) return
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
        for (const node of nodes) {
            const old = before.get(node.dataset.walletRow)
            const shift = old === undefined ? 0 : old - node.offsetTop
            if (shift) node.animate([{ transform: `translateY(${shift}px)` }, { transform: 'translateY(0)' }], SLIDE)
        }
    }, [rows, order])
    return (ids) => { droppedOrder.current = ids.join(',') }
}

function clearDrag(drag) {
    const active = drag.current
    if (!active) return
    drag.current = null
    cancelAnimationFrame(active.frame)
    delete active.list.dataset.reordering
    delete active.row.dataset.dragging
    for (const node of active.nodes) node.style.removeProperty('transform')
    window.removeEventListener('wheel', active.preventWheel, true)
    if (active.list.hasPointerCapture(active.pointerId)) active.list.releasePointerCapture(active.pointerId)
}

function targetIndex(active, dy) {
    const center = active.centers[active.source] + dy
    let index = active.source
    while (index > 0 && center < active.centers[index - 1]) index -= 1
    while (index < active.centers.length - 1 && center > active.centers[index + 1]) index += 1
    return index
}

function dragOffset(active) {
    return active.startOffset + active.y - active.startY + active.list.scrollTop - active.startScroll
}

function previewDrag(active, time) {
    active.frame = 0
    const { list, y, top, bottom, maxScroll, source } = active
    const dt = Math.min(32, time - (active.lastFrame ?? time - 16))
    active.lastFrame = time
    const edge = Math.min(SCROLL_EDGE, (bottom - top) / 2)
    const direction = y < top + edge ? -1 : y > bottom - edge ? 1 : 0
    const scroll = list.scrollTop
    const nextScroll = Math.max(0, Math.min(maxScroll, scroll + direction * dt * 0.85))
    if (direction && nextScroll !== scroll) list.scrollTop = nextScroll

    const dy = dragOffset(active)
    active.row.style.transform = `translateY(${dy}px)`
    const target = targetIndex(active, dy)
    if (target !== active.target) {
        const first = Math.min(source, active.target, target)
        const last = Math.max(source, active.target, target)
        for (let index = first; index <= last; index += 1) {
            if (index === source) continue
            const node = active.nodes[index]
            if (source < index && index <= target) node.style.transform = `translateY(${-active.stride}px)`
            else if (target <= index && index < source) node.style.transform = `translateY(${active.stride}px)`
            else node.style.removeProperty('transform')
        }
        active.target = target
    }
    if (direction && nextScroll !== scroll) active.frame = requestAnimationFrame(next => previewDrag(active, next))
    else active.lastFrame = null
}

function WalletListPage({ wallets, testnet, totalOf, list, activeId, onSettings, onOpenWallet, onAdd, onReorder, orderError, onBack }) {
    const [menu, setMenu] = useState('closed')
    const [reordering, setReordering] = useState(false)
    const drag = useRef(null)
    const rows = useRef(null)
    const trigger = useRef(null)
    const picker = useRef(null)

    const adding = menu === 'open'
    const closeMenu = () => {
        const animated = window.WalletHost && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        setMenu(animated ? 'closing' : 'closed')
    }

    useEffect(() => {
        if (menu !== 'closing') return
        const timer = setTimeout(() => setMenu('closed'), 180)
        return () => clearTimeout(timer)
    }, [menu])

    useEffect(() => {
        if (!adding) return
        const outside = (event) => {
            if (!picker.current?.contains(event.target)) closeMenu()
        }
        const escape = (event) => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            closeMenu()
            trigger.current?.focus()
        }
        document.addEventListener('pointerdown', outside)
        document.addEventListener('focusin', outside)
        document.addEventListener('keydown', escape, true)
        return () => {
            document.removeEventListener('pointerdown', outside)
            document.removeEventListener('focusin', outside)
            document.removeEventListener('keydown', escape, true)
        }
    }, [adding])

    const deleted = wallets.filter((wallet) => wallet.deletedAt)
    const showDeleted = list === 'deleted'
    const shown = showDeleted ? deleted : wallets.filter((wallet) => !wallet.deletedAt)

    const canReorder = !showDeleted && shown.length > 1
    const editing = canReorder && reordering
    const order = shown.map(wallet => wallet.id).join(',')
    useLayoutEffect(() => () => clearDrag(drag), [editing, order])
    const skipDropSlide = useRowSlide(rows, order)

    const move = (id, index) => {
        const ids = shown.map(wallet => wallet.id)
        const source = ids.indexOf(id)
        if (source < 0 || index < 0 || index >= ids.length || source === index) return
        ids.splice(source, 1)
        ids.splice(index, 0, id)
        onReorder(ids, true)
    }

    const startDrag = (event, source) => {
        if (drag.current || event.button !== 0 || !event.isPrimary) return
        const handle = event.currentTarget
        const list = rows.current
        const nodes = [...list.querySelectorAll('[data-wallet-row]')]
        const row = nodes[source]
        const { top, bottom } = list.getBoundingClientRect()
        const startScroll = list.scrollTop
        const maxScroll = list.scrollHeight - list.clientHeight
        const centers = nodes.map(node => node.offsetTop + node.offsetHeight / 2)
        const stride = row.offsetHeight + parseFloat(getComputedStyle(list).rowGap)
        const preventWheel = (wheel) => wheel.preventDefault()

        event.preventDefault()
        if (event.pointerType === 'mouse') handle.focus({ preventScroll: true })
        const animatedTop = row.getAnimations().length ? row.getBoundingClientRect().top : null
        for (const node of nodes) for (const animation of node.getAnimations()) animation.cancel()
        const startOffset = animatedTop === null ? 0 : animatedTop - row.getBoundingClientRect().top
        list.setPointerCapture(event.pointerId)
        window.addEventListener('wheel', preventWheel, { capture: true, passive: false })
        list.dataset.reordering = ''
        row.dataset.dragging = ''
        if (startOffset) row.style.transform = `translateY(${startOffset}px)`
        drag.current = {
            list, nodes, row, centers, stride, top, bottom, startScroll, maxScroll, startOffset, preventWheel,
            pointerId: event.pointerId, source, target: source, startY: event.clientY, y: event.clientY, frame: 0,
        }
    }

    const trackDrag = (event) => {
        const active = drag.current
        if (!active || active.pointerId !== event.pointerId) return
        active.y = event.clientY
        if (!active.frame) active.frame = requestAnimationFrame(time => previewDrag(active, time))
    }

    const endDrag = (event) => {
        const active = drag.current
        if (!active || event.pointerId !== active.pointerId) return
        if (event.type === 'pointerup') active.y = event.clientY
        const target = targetIndex(active, dragOffset(active))
        clearDrag(drag)
        if (target === active.source) return
        const ids = active.nodes.map(node => node.dataset.walletRow)
        const [id] = ids.splice(active.source, 1)
        ids.splice(target, 0, id)
        skipDropSlide(ids)
        onReorder(ids, true)
    }

    return (
        <div className={styles.list}>
            <div className={styles.header}>
                <h1 className={styles.title}>Crypto Wallet</h1>
                {!showDeleted && window.WalletHost && menu !== 'closed' && (
                    <div className={styles.dim} data-over="" data-closing={menu === 'closing' || undefined} aria-hidden="true" />
                )}
                {!showDeleted && (
                    <div ref={picker} className={styles.picker}>
                        <button ref={trigger} className={styles.round} type="button" aria-label={adding ? 'Close' : 'Add wallet'} aria-expanded={adding}
                            onClick={() => adding ? closeMenu() : setMenu('open')}>
                            <PlusIcon />
                        </button>
                        {menu !== 'closed' && (
                            <div className={styles.popover} data-closing={menu === 'closing' || undefined}>
                                <AddOptions onChoose={(screen) => { setMenu('closed'); onAdd(screen) }} />
                            </div>
                        )}
                    </div>
                )}
            </div>
            <div className={styles.listTools}>
                {showDeleted && <button className={styles.round} type="button" aria-label="Back" onClick={onBack}><BackIcon /></button>}
                <h2 className={styles.listHeading}>{showDeleted ? 'Deleted wallets' : 'My wallets'}</h2>
                {canReorder && <button className={styles.reorder} type="button" aria-pressed={editing} onClick={() => setReordering(value => !value)}>{editing ? 'Done' : 'Reorder'}</button>}
                {!showDeleted && <button className={styles.round} type="button" aria-label="Wallet settings" title="Wallet settings" onClick={onSettings}><SettingsIcon /></button>}
            </div>
            {orderError && <p role="alert" className={styles.notice}>{orderError}</p>}
            {testnet && <p className={styles.notice}>Testnet. These coins are for testing and have no real value. Do not send real coins here.</p>}
            <div ref={rows} key={window.WalletHost ? list : undefined} className={styles.rows} data-wallet-list={list}
                onPointerMove={trackDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
                {shown.map((wallet, index) => (
                    <div key={wallet.id} className={styles.walletItem} data-wallet-row={wallet.id}>
                        <WalletRow wallet={wallet} total={totalOf(wallet.id)}
                            active={wallet.id === activeId} onOpen={() => onOpenWallet(wallet.id)} />
                        {editing && <button className={styles.drag} type="button" aria-label={`Reorder ${wallet.name}`}
                            aria-description="Drag or use the up and down arrow keys"
                            onPointerDown={(event) => startDrag(event, index)}
                            onKeyDown={(event) => {
                                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                                event.preventDefault()
                                event.stopPropagation()
                                if (!drag.current) move(wallet.id, index + (event.key === 'ArrowUp' ? -1 : 1))
                            }}><span aria-hidden="true" /></button>}
                    </div>
                ))}
                {shown.length === 0 && <div className={styles.emptyState}>
                    <span className={styles.emptyIcon} aria-hidden="true">{showDeleted ? <DeleteIcon /> : <EmptyArt name="wallet" />}</span>
                    <p className={styles.empty}>{showDeleted ? 'No deleted wallets' : 'No wallets yet'}</p>
                    <p className={styles.emptyHint}>{showDeleted ? 'Wallets you delete stay here, so you can bring them back later.' : 'Create a new wallet or add one you already have.'}</p>
                </div>}
            </div>

        </div>
    )
}

export default WalletListPage
