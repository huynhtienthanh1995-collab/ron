import { useEffect, useRef, useState } from 'react'

interface Props {
  onSubmit: (pin: string) => Promise<string | null>
  onCancel: () => void
  title?: string
  /** Việc thứ hai làm được ngay trên bàn phím này. needsPin: nhập PIN trước rồi mới chạy. */
  extra?: { label: string; title: string; needsPin: boolean; run: (pin: string) => Promise<string | null> }
}

/** Bàn phím số nhập mã PIN quản trị, dùng tốt trên màn cảm ứng, gõ được bằng bàn phím thường. */
export default function PinPad({ onSubmit, onCancel, title = 'Mã quản trị', extra }: Props): React.JSX.Element {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [forExtra, setForExtra] = useState(false)
  const press = (k: string): void => {
    setErr(null)
    if (k === '⌫') setPin((p) => p.slice(0, -1))
    else if (pin.length < 8) setPin((p) => p + k)
  }
  const send = async (run: Props['onSubmit']): Promise<void> => {
    const e = await run(pin)
    if (e) {
      setErr(e)
      setPin('')
    }
  }
  const submit = (): Promise<void> => send(forExtra && extra ? extra.run : onSubmit)
  const runExtra = (): void => {
    if (!extra) return
    setErr(null)
    if (extra.needsPin && !pin) setForExtra(true)
    else void send(extra.run)
  }

  const onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (/^\d$/.test(e.key)) press(e.key)
    else if (e.key === 'Backspace') press('⌫')
    else if (e.key === 'Enter') {
      if (!e.repeat) void submit()
    } else if (e.key === 'Escape') onCancel()
    else return
    e.preventDefault()
  }
  const keyRef = useRef(onKey)
  keyRef.current = onKey
  useEffect(() => {
    const h = (e: KeyboardEvent): void => keyRef.current(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  return (
    <div className="modal" onPointerUp={(e) => e.stopPropagation()}>
      <div className="pinpad">
        <h3>{forExtra && extra ? extra.title : title}</h3>
        <div className="pin-dots">{pin.replace(/./g, '●') || ' '}</div>
        {err && <div className="err">{err}</div>}
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((k) => (
            <button key={k} onClick={() => (k === 'OK' ? void submit() : press(k))}>
              {k}
            </button>
          ))}
        </div>
        {extra && !forExtra && (
          <button className="pin-extra" onClick={runExtra}>
            {extra.label}
          </button>
        )}
        <button className="link" onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </div>
  )
}
