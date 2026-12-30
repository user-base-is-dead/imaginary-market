import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react'

const natural = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content')

/** A text box that gets taller with what is written in it, so all of it can be read. `oneLine`: Enter doesn't start a new line. */
export default function Grow({ oneLine, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { oneLine?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (natural || !el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 2 + 'px'
  }, [rest.value])
  return (
    <textarea
      rows={1}
      {...rest}
      ref={box}
      className="grow"
      onKeyDown={(e) => {
        if (oneLine && e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault()
      }}
    />
  )
}
