function EyeIcon({ size = 15, off = false }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M2.5 12C4.6 7.9 8 5.8 12 5.8C16 5.8 19.4 7.9 21.5 12C19.4 16.1 16 18.2 12 18.2C8 18.2 4.6 16.1 2.5 12Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
            <circle cx="12" cy="12" r="2.8" stroke="currentColor" strokeWidth="1.8" />
            {off && <path d="M4 4L20 20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
        </svg>
    )
}

export default EyeIcon
