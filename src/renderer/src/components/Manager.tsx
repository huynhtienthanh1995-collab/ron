import { useCallback, useEffect, useRef, useState } from 'react'

/** Mục Quản lý trong Admin: chừa chỗ trống, tiến trình chính đặt trang quản lý của máy chủ vào đúng chỗ đó. */
export function ManagerTab(): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: true, error: null })

  const rect = (): { x: number; y: number; width: number; height: number } => {
    const { x, y, width, height } = box.current!.getBoundingClientRect()
    return { x, y, width, height }
  }
  const open = useCallback(async () => {
    setState({ busy: true, error: null })
    setState({ busy: false, error: await window.ronbooth.manager.show(rect()) })
  }, [])

  useEffect(() => {
    void open()
    const move = (): void => {
      if (box.current) void window.ronbooth.manager.move(rect())
    }
    const ro = new ResizeObserver(move)
    ro.observe(box.current!)
    window.addEventListener('resize', move)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', move)
      void window.ronbooth.manager.hide()
    }
  }, [open])

  return (
    <div className="manager">
      <div className="manager-bar">
        <b>Quản lý khách và booth</b>
        <button className="ghost" disabled={state.busy} onClick={() => void open()}>
          Tải lại
        </button>
      </div>
      <div className="manager-box" ref={box}>
        {state.busy ? 'Đang mở trang quản lý…' : state.error}
      </div>
    </div>
  )
}
