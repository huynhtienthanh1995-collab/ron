import { useEffect, useRef, useState } from 'react'
import { MAKEUP_MAX, SHADES, type Face } from '@shared/makeup'
import { hasTone, NO_TONE, TONE_MAX, type Tone } from '@shared/tone'
import type { BoothEvent, Template } from '@shared/types'
import { composePrint, loadImage, type Look } from '../lib/compose'
import { findFaces } from '../lib/faces'
import FaceChip from './FaceChip'

interface Props {
  template: Template
  photos: string[]
  event: BoothEvent | null
  look: Look
  tones: Tone[]
  /** Cho chỉnh sáng và màu. */
  color: boolean
  /** Cho chỉnh mịn da và trang điểm. */
  beauty: boolean
  qr(): Promise<string | null>
  /** Ảnh ghép xem nhanh, độ phân giải thấp. */
  onPreview(image: string): void
  onDone(tones: Tone[]): void
  onCancel(): void
}

/** Cạnh dài của ảnh dùng để xem nhanh: vừa cỡ hiện trên màn hình, kéo thanh trượt không bị khựng. */
const QUICK_MAX = 1000
const QUICK_SCALE = 0.5

export const isEdited = (t: Tone): boolean => t.smooth !== undefined || !!t.lips || !!t.blush || hasTone(t)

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

/** Chỉnh sáng, màu, mịn da và trang điểm ở màn xem lại. Chỉ đổi ảnh khách, không đụng khung. */
export default function ToneEditor({ template, photos, event, look, tones, color, beauty, qr, onPreview, onDone, onCancel }: Props): React.JSX.Element {
  const [list, setList] = useState<Tone[]>(() => photos.map((_, i) => tones[i] ?? NO_TONE))
  // null là chỉnh mọi ảnh cùng lúc.
  const [pick, setPick] = useState<number | null>(null)
  const [tab, setTab] = useState<'color' | 'beauty'>(color ? 'color' : 'beauty')
  const [finding, setFinding] = useState<'wait' | 'done' | 'fail'>('wait')
  const listRef = useRef(list)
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

  const update = (fn: (t: Tone, i: number) => Tone): void => {
    const next = listRef.current.map(fn)
    listRef.current = next
    setList(next)
    void show(next)
  }
  const change = (part: Partial<Tone>): void => update((t, i) => (pick === null || pick === i ? { ...t, ...part } : t))

  // Chỉ dò khuôn mặt khi khách mở phần trang điểm: máy yếu mất vài giây lần đầu.
  const looked = useRef(false)
  useEffect(() => {
    if (tab !== 'beauty' || looked.current) return
    looked.current = true
    void (async () => {
      try {
        for (let i = 0; i < photos.length && alive.current; i++) {
          if (listRef.current[i].faces) continue
          const faces = await findFaces(photos[i])
          if (alive.current) update((t, k) => (k === i ? { ...t, faces } : t))
        }
        if (alive.current) setFinding('done')
      } catch (e) {
        console.warn('[trang điểm] không nhận được khuôn mặt:', e)
        if (alive.current) setFinding('fail')
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  const reset = (): void => {
    update((t) => ({ ...NO_TONE, faces: t.faces?.map((f) => ({ ...f, off: undefined })) }))
  }

  const cur = list[pick ?? 0] ?? NO_TONE
  const slider = (key: 'light' | 'warm', label: string, low: string, high: string): React.JSX.Element => (
    <label className={`tone-slider ${key}`}>
      <b>{label}</b>
      <span>{low}</span>
      <input type="range" min={-TONE_MAX} max={TONE_MAX} step={5} value={cur[key]} aria-label={label} onChange={(e) => change({ [key]: Number(e.target.value) })} />
      <span>{high}</span>
    </label>
  )

  const level = (key: 'smooth' | 'lips' | 'blush', label: string, max: number, value: number, disabled = false): React.JSX.Element => (
    <label className={`tone-slider level ${key}`}>
      <b>{label}</b>
      <input type="range" min={0} max={max} step={max / 10} value={value} disabled={disabled} aria-label={label} onChange={(e) => change({ [key]: Number(e.target.value) })} />
    </label>
  )
  const shown = list.flatMap((t, i) => (pick === null || pick === i ? (t.faces ?? []).map((face: Face, k) => ({ face, i, k })) : []))

  return (
    <div className="tone-editor">
      {color && beauty ? (
        <div className="tone-tabs">
          <button className={tab === 'color' ? 'on' : ''} onClick={() => setTab('color')}>
            Sáng và màu
          </button>
          <button className={tab === 'beauty' ? 'on' : ''} onClick={() => setTab('beauty')}>
            Da và trang điểm
          </button>
        </div>
      ) : (
        <h2>{color ? 'Chỉnh sáng và màu' : 'Mịn da và trang điểm'}</h2>
      )}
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
      {tab === 'color' ? (
        <>
          {slider('light', 'Sáng / tối', 'Tối', 'Sáng')}
          {slider('warm', 'Ấm / lạnh', 'Lạnh', 'Ấm')}
        </>
      ) : (
        <>
          {level('smooth', 'Mịn da', 10, cur.smooth ?? look.beauty ?? 0)}
          {level('lips', 'Son môi', MAKEUP_MAX, cur.lips ?? 0, !shown.length)}
          {level('blush', 'Má hồng', MAKEUP_MAX, cur.blush ?? 0, !shown.length)}
          <div className="shades">
            {SHADES.map((s) => (
              <button key={s.id} className={(cur.shade ?? SHADES[0].id) === s.id ? 'on' : ''} disabled={!shown.length} onClick={() => change({ shade: s.id })}>
                <i style={{ background: s.lip }} />
                {s.label}
              </button>
            ))}
          </div>
          {finding === 'wait' && <p className="hint">Đang tìm khuôn mặt…</p>}
          {finding === 'fail' && <p className="hint">Máy này chưa nhận được khuôn mặt nên chưa trang điểm được. Mịn da vẫn dùng được.</p>}
          {finding === 'done' && !shown.length && <p className="hint">Không thấy khuôn mặt nào trong ảnh để trang điểm.</p>}
          {shown.length > 1 && (
            <>
              <p className="hint">Chạm vào người không muốn trang điểm</p>
              <div className="face-chips">
                {shown.map(({ face, i, k }) => (
                  <FaceChip
                    key={`${i}-${k}`}
                    photo={photos[i]}
                    face={face}
                    label={`Trang điểm người ${k + 1} trong ảnh ${i + 1}`}
                    onToggle={() => update((t, n) => (n === i ? { ...t, faces: t.faces?.map((f, m) => (m === k ? { ...f, off: !f.off } : f)) } : t))}
                  />
                ))}
              </div>
            </>
          )}
        </>
      )}
      <button className="primary" onClick={() => onDone(list)}>
        Dùng ảnh này
      </button>
      <button disabled={!list.some(isEdited)} onClick={reset}>
        Về ảnh gốc
      </button>
      <button className="ghost" onClick={onCancel}>
        Bỏ chỉnh, quay lại
      </button>
    </div>
  )
}
