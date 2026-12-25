import './Brand.css'

export function Mark({ size = 30 }: { size?: number }) {
  return <img src="/im.png" className="mark" width={size} height={size} alt="" />
}

export function Logo({ onWhite = false, className = '' }: { onWhite?: boolean; className?: string } = {}) {
  return <img src={onWhite ? '/imaginary-ink.png' : '/imaginary.png'} className={('logo ' + className).trim()} width={144} height={30} alt="imaginary" />
}
