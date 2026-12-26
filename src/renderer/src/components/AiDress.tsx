import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import type { AiStatus, AiWish } from '@shared/types'
import { finishAi, photoForAi } from '../lib/ai-photo'

interface Props {
  characters: AiStatus['characters']
  freeText: boolean
  /** In dòng "Ảnh tạo bằng AI" lên ảnh. */
  label: boolean
  /** Ảnh gốc của từng ô. */
  photos: string[]
  /** Ảnh đang nằm trong khung (có thể đã là ảnh AI). */
  current: string[]
  /** Tỉ lệ rộng/cao của từng ô. */
  aspects: number[]
  /** Còn được tạo bao nhiêu ảnh AI trong lượt này. */
  left: number
  agreed: boolean
  onAgree(): void
  /** Vừa tạo xong một ảnh AI. */
  onMade(): void
  onUse(index: number, image: string): void
  onClose(): void
}

/** Khách vẫn đang dùng máy: đếm lại giờ tự về màn chờ. */
const stay = (): void => void window.dispatchEvent(new Event('keydown'))

/** Hoá trang AI ở màn xem lại: đồng ý, chọn ảnh và nhân vật (hoặc tự mô tả), chờ vẽ, rồi lấy hoặc bỏ. */
export default function AiDress({ characters, freeText, label: withLabel, photos, current, aspects, left, agreed, onAgree, onMade, onUse, onClose }: Props): React.JSX.Element {
  const [index, setIndex] = useState(0)
  const [own, setOwn] = useState(characters.length === 0)
  const [text, setText] = useState('')
  const [qr, setQr] = useState<string | null>(null)
  const [drawing, setDrawing] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sec, setSec] = useState(0)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      void window.ronbooth.ai.cancel()
    }
  }, [])

  useEffect(() => {
    if (!drawing) return
    setSec(0)
    const t = setInterval(() => {
      setSec((s) => s + 1)
      stay()
    }, 1000)
    return () => clearInterval(t)
  }, [drawing])

  // Mã QR để khách gõ bằng điện thoại, vì booth thường không có bàn phím.
  useEffect(() => {
    if (!own || drawing || result) return
    let on = true
    setQr(null)
    const off = window.ronbooth.ai.onWish((t) => {
      if (!on) return
      stay()
      setText(t)
      setQr(null)
    })
    void window.ronbooth.ai.ask().then(async (url) => {
      const code = url && (await QRCode.toDataURL(url, { margin: 1, width: 360 }))
      if (on && code) setQr(code)
    })
    return () => {
      on = false
      off()
    }
  }, [own, drawing, result])

  const draw = async (wish: AiWish, label: string): Promise<void> => {
    setError(null)
    setDrawing(label)
    try {
      const r = await window.ronbooth.ai.draw(await photoForAi(photos[index], aspects[index]), wish)
      if (!alive.current) return
      if ('image' in r) {
        onMade()
        const done = await finishAi(r.image, aspects[index], withLabel)
        if (alive.current) setResult(done)
      } else setError(r.error)
    } catch {
      if (alive.current) setError('Chưa tạo được ảnh AI, bạn thử lại nhé.')
    } finally {
      if (alive.current) {
        setDrawing(null)
        stay()
      }
    }
  }

  if (!agreed) {
    return (
      <div className="ai-panel">
        <div className="ai-card">
          <h2>Hoá trang bằng AI</h2>
          <p>Ảnh của bạn sẽ được gửi qua internet tới dịch vụ AI của Google ở nước ngoài để vẽ trang phục mới. Máy chủ RonBooth không lưu ảnh gửi đi. Google có thể giữ tạm một thời gian để kiểm tra vi phạm.</p>
          <p>
            Chỉ dùng khi <b>mọi người trong ảnh đều từ 18 tuổi</b> và đều đồng ý.
          </p>
          <button className="primary" onClick={onAgree}>
            Tất cả đều từ 18 tuổi và đồng ý
          </button>
          <button className="ghost" onClick={onClose}>
            Không, giữ ảnh thường
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="ai-panel">
      <div className="ai-card wide">
        {drawing ? (
          <>
            <h2>AI đang vẽ: {drawing}</h2>
            <img className="ai-wait" src={photos[index]} alt="" />
            <p role="status">Thường mất khoảng một phút. Đã chờ {sec} giây.</p>
            <button className="ghost" onClick={onClose}>
              Thôi, giữ ảnh thường
            </button>
          </>
        ) : result ? (
          <>
            <h2>Bạn thích ảnh nào?</h2>
            <div className="ai-pair">
              <button onClick={onClose}>
                <img src={current[index]} alt="" />
                <span>Giữ ảnh cũ</span>
              </button>
              <button className="on" onClick={() => onUse(index, result)}>
                <img src={result} alt="" />
                <span>Dùng ảnh AI này</span>
              </button>
            </div>
            {left > 0 && (
              <button className="ghost" onClick={() => setResult(null)}>
                Thử nhân vật khác (còn {left} lần)
              </button>
            )}
          </>
        ) : (
          <>
            <h2>Bạn muốn hoá trang thành ai?</h2>
            {photos.length > 1 && (
              <div className="ai-photos">
                {photos.map((p, i) => (
                  <button key={i} className={i === index ? 'on' : ''} aria-label={`Ảnh ${i + 1}`} onClick={() => setIndex(i)}>
                    <img src={p} alt="" />
                  </button>
                ))}
              </div>
            )}
            {error && <p className="err">{error}</p>}
            {left <= 0 ? (
              <p>Bạn đã dùng hết số lần tạo ảnh AI của lượt này.</p>
            ) : own ? (
              <div className="ai-own">
                <div>
                  <textarea value={text} maxLength={120} rows={3} placeholder="Ví dụ: hiệp sĩ trong lâu đài tuyết" onChange={(e) => setText(e.target.value)} />
                  <button className="primary" disabled={text.trim().length < 3} onClick={() => void draw({ text }, text)}>
                    Vẽ nhân vật này
                  </button>
                </div>
                {qr && (
                  <div>
                    <img className="qr" src={qr} alt="QR nhập mô tả" />
                    <p>Hoặc quét mã để gõ bằng điện thoại</p>
                  </div>
                )}
              </div>
            ) : (
              <div className="ai-grid">
                {characters.map((c) => (
                  <button key={c.id} onClick={() => void draw({ character: c.id }, c.label)}>
                    {c.image ? <img src={c.image} alt="" /> : <div className="ai-blank">?</div>}
                    <span>{c.label}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="ai-foot">
              {freeText && characters.length > 0 && left > 0 && <button onClick={() => setOwn(!own)}>{own ? 'Chọn nhân vật có sẵn' : 'Tự mô tả nhân vật'}</button>}
              <button className="ghost" onClick={onClose}>
                Giữ ảnh thường
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
