import { useEffect, useRef, useState } from 'react'
import { hasTone, NO_TONE, TONE_MAX, type Tone } from '@shared/tone'
import type { BoothEvent, Template } from '@shared/types'
import { composePrint, loadImage, type Look } from '../lib/compose'

interface Props {
  template: Template
  photos: string[]
  event: BoothEvent | null
  look: Look
  tones: Tone[]
  qr(): Promise<string | null>
  /** Ảnh ghép xem nhanh, độ phân giải thấp. */
  onPreview(image: string): void
  onDone(tones: Tone[]): void
  onCancel(): void
}

/** Cạnh dài của ảnh dùng để xem nhanh: vừa cỡ hiện trên màn hình, kéo thanh trượt không bị khựng. */
const QUICK_MAX = 1000
const QUICK_SCALE = 0.5

async function shrink(src: string): Promise<string> {
  const img = await loadImage(src)
  const k = Math.min(1, QUICK_MAX / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.round(img.naturalWidth * k)
  c.height = Math.round(img.naturalHeight * k)
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.92)
}

/** Chỉnh sáng và nhiệt độ màu ở màn xem lại. Chỉ đổi ảnh khách, không đụng khung. */
export default function ToneEditor({ template, photos, event, look, tones, qr, onPreview, onDone, onCancel }: Props): React.JSX.Element {
  const [list, setList] = useState<Tone[]>(() => photos.map((_, i) => tones[i] ?? NO_TONE))
  // null là chỉnh mọi ảnh cùng lúc.
  const [pick, setPick] = useState<number | null>(null)
  const small = useRef<Promise<string[]> | null>(null)
  const wanted = useRef<Tone[] | null>(null)
  const running = useRef(false)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])

  // Kéo nhanh hơn máy ghép kịp thì bỏ các mức ở giữa, chỉ ghép mức mới nhất.
  const show = async (next: Tone[]): Promise<void> => {
    wanted.current = next
    if (running.current) return
    running.current = true
    try {
      small.current ??= Promise.all(photos.map(shrink))
      const [quick, url] = await Promise.all([small.current, qr()])
      while (wanted.current && alive.current) {
        const now = wanted.current
        wanted.current = null
        const image = await composePrint(template, quick, event, { ...look, tones: now, qr: url, scale: QUICK_SCALE })
        if (alive.current) onPreview(image)
      }
    } catch (e) {
      console.warn('[chỉnh màu] không ghép được ảnh xem nhanh:', e)
    } finally {
      running.current = false
    }
  }

  const change = (part: Partial<Tone>): void => {
    const next = list.map((t, i) => (pick === null || pick === i ? { ...t, ...part } : t))
    setList(next)
    void show(next)
  }

  const reset = (): void => {
    const next = photos.map(() => NO_TONE)
    setList(next)
    void show(next)
  }

  const cur = list[pick ?? 0] ?? NO_TONE
  const slider = (key: keyof Tone, label: string, low: string, high: string): React.JSX.Element => (
    <label className={`tone-slider ${key}`}>
      <b>{label}</b>
      <span>{low}</span>
      <input type="range" min={-TONE_MAX} max={TONE_MAX} step={5} value={cur[key]} aria-label={label} onChange={(e) => change({ [key]: Number(e.target.value) })} />
      <span>{high}</span>
    </label>
  )

  return (
    <div className="tone-editor">
      <h2>Chỉnh sáng và màu</h2>
      {photos.length > 1 && (
        <div className="tone-pick">
          <button className={pick === null ? 'on' : ''} onClick={() => setPick(null)}>
            Tất cả
          </button>
          {photos.map((src, i) => (
            <button key={i} className={pick === i ? 'on' : ''} aria-label={`Ảnh ${i + 1}`} onClick={() => setPick(i)}>
              <img src={src} alt="" />
            </button>
          ))}
        </div>
      )}
      {slider('light', 'Sáng / tối', 'Tối', 'Sáng')}
      {slider('warm', 'Ấm / lạnh', 'Lạnh', 'Ấm')}
      <button className="primary" onClick={() => onDone(list)}>
        Dùng ảnh này
      </button>
      <button disabled={!list.some(hasTone)} onClick={reset}>
        Về ảnh gốc
      </button>
      <button className="ghost" onClick={onCancel}>
        Bỏ chỉnh, quay lại
      </button>
    </div>
  )
}
