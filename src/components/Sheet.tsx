import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Dims the app and slides its child up from the bottom (centered on wide screens). */
export default function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return createPortal(
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>{children}</div>,
    document.body,
  )
}
