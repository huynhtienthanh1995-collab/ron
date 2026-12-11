import { useState } from 'react'

interface Props {
  onSubmit: (pin: string) => Promise<string | null>
  onCancel: () => void
}

/** Bàn phím số nhập mã PIN quản trị, dùng tốt trên màn cảm ứng. */
export default function PinPad({ onSubmit, onCancel }: Props): React.JSX.Element {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const press = (k: string): void => {
    setErr(null)
    if (k === '⌫') setPin((p) => p.slice(0, -1))
    else if (pin.length < 8) setPin((p) => p + k)
  }
  const submit = async (): Promise<void> => {
    const e = await onSubmit(pin)
    if (e) {
      setErr(e)
      setPin('')
    }
  }
  return (
    <div className="modal" onPointerUp={(e) => e.stopPropagation()}>
      <div className="pinpad">
        <h3>Mã quản trị</h3>
        <div className="pin-dots">{pin.replace(/./g, '●') || ' '}</div>
        {err && <div className="err">{err}</div>}
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'OK'].map((k) => (
            <button key={k} onClick={() => (k === 'OK' ? void submit() : press(k))}>
              {k}
            </button>
          ))}
        </div>
        <button className="link" onClick={onCancel}>
          Huỷ
        </button>
      </div>
    </div>
  )
}
