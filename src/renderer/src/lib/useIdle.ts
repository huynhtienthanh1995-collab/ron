import { useEffect, useRef } from 'react'

/** Gọi onIdle khi không có thao tác chạm/chuột/phím trong `seconds` giây. */
export function useIdle(seconds: number, onIdle: () => void, enabled = true): void {
  const cb = useRef(onIdle)
  cb.current = onIdle
  useEffect(() => {
    if (!enabled || seconds <= 0) return
    let t = window.setTimeout(() => cb.current(), seconds * 1000)
    const reset = (): void => {
      window.clearTimeout(t)
      t = window.setTimeout(() => cb.current(), seconds * 1000)
    }
    const evs = ['pointerdown', 'keydown', 'touchstart'] as const
    evs.forEach((e) => window.addEventListener(e, reset))
    return () => {
      window.clearTimeout(t)
      evs.forEach((e) => window.removeEventListener(e, reset))
    }
  }, [seconds, enabled])
}
