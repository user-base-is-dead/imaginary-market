function OrderIcon({ size = 24 }) {
    return (
        <svg className="ci" style={{ '--ic': '#f2801c' }} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path className="b" d="M6.2 8.2h11.6l.9 11.2a1.4 1.4 0 0 1-1.4 1.5H6.7a1.4 1.4 0 0 1-1.4-1.5z" />
            <path className="o" d="M8.8 10.6V7.2a3.2 3.2 0 0 1 6.4 0v3.4" />
        </svg>
    )
}

export default OrderIcon
