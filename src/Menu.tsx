import { useEffect, useRef, useState, type ReactNode } from 'react'

export function Menu({
  label,
  trigger,
  children,
  side = '',
  disabled = false,
}: {
  label: string
  trigger: ReactNode
  children: ReactNode
  side?: string
  disabled?: boolean
}) {
  const [open, toggle] = useState(false)
  const el = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function leave(e: Event) {
      if (!(e.target instanceof Node && el.current?.contains(e.target))) toggle(false)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        toggle(false)
        el.current?.querySelector('button')?.focus()
      }
    }
    const hide = () => toggle(false)
    document.addEventListener('pointerdown', leave)
    document.addEventListener('focusin', leave)
    document.addEventListener('keydown', key)
    window.addEventListener('blur', hide)
    return () => {
      document.removeEventListener('pointerdown', leave)
      document.removeEventListener('focusin', leave)
      document.removeEventListener('keydown', key)
      window.removeEventListener('blur', hide)
    }
  }, [open])
  return (
    <div ref={el} className={'menu ' + side}>
      <button
        aria-label={label}
        title={label}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => toggle(!open)}
      >
        {trigger}
      </button>
      {open && (
        <div
          className="menu-list"
          onClick={(e) => {
            if ((e.target as Element).closest('button')) toggle(false)
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}
