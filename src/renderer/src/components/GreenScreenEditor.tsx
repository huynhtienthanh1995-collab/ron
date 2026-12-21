import { useEffect, useMemo, useRef, useState } from 'react'
import type { GreenScreen, Settings } from '@shared/types'
import { guessKeyColor } from '@shared/chroma'
import LiveView, { type LiveViewHandle } from './LiveView'
import { loadImage } from '../lib/compose'

export const DEFAULT_GS: GreenScreen = {
  enabled: false,
  color: '#3cb043',
  tolerance: 40,
  smoothness: 30,
  backgrounds: [],
  pick: 'guest'
}

/** Cài đặt phông xanh của một sự kiện: màu nền, độ nhạy, ảnh nền, xem thử với máy ảnh. */
export function GreenScreenEditor({
  value,
  onChange,
  settings
}: {
  value: GreenScreen | undefined
  onChange: (g: GreenScreen) => void
  settings: Settings | null
}): React.JSX.Element {
  const gs = { ...DEFAULT_GS, ...value }
  const set = (p: Partial<GreenScreen>): void => onChange({ ...gs, ...p })
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [imgs, setImgs] = useState<Record<string, HTMLImageElement>>({})
  const [testing, setTesting] = useState(false)
  const [testBg, setTestBg] = useState(0)
  const live = useRef<LiveViewHandle>(null)

  useEffect(() => {
    for (const b of gs.backgrounds) {
      if (thumbs[b]) continue
      void window.ronbooth.templates.readOverlay(b).then(async (u) => {
        if (!u) return
        setThumbs((t) => ({ ...t, [b]: u }))
        const im = await loadImage(u).catch(() => null)
        if (im) setImgs((m) => ({ ...m, [b]: im }))
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gs.backgrounds.join('|')])

  const testChroma = useMemo(
    () =>
      testing
        ? { color: gs.color, tolerance: gs.tolerance, smoothness: gs.smoothness, bg: imgs[gs.backgrounds[testBg]] ?? null }
        : null,
    [testing, gs.color, gs.tolerance, gs.smoothness, imgs, gs.backgrounds, testBg]
  )

  // Lấy màu phông từ hình máy ảnh: đọc viền khung hình (người đứng giữa, phông ở mép).
  const pickFromCamera = async (): Promise<void> => {
    const snap = live.current?.snapshot()
    if (!snap) return
    const im = await loadImage(snap)
    const c = document.createElement('canvas')
    c.width = 320
    c.height = Math.round((320 * im.naturalHeight) / im.naturalWidth)
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(im, 0, 0, c.width, c.height)
    set({ color: guessKeyColor(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height) })
  }

  return (
    <fieldset>
      <legend>Phông xanh (tách nền)</legend>
      <label className="check">
        <input type="checkbox" checked={gs.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        Bật phông xanh: xoá nền màu phía sau khách và thay bằng ảnh nền
      </label>
      {gs.enabled && (
        <>
          <div className="row gs-color">
            <label>
              Màu cần xoá
              <input type="color" value={gs.color} onChange={(e) => set({ color: e.target.value })} />
            </label>
            <button type="button" onClick={() => set({ color: '#3cb043' })}>
              Phông xanh lá
            </button>
            <button type="button" onClick={() => set({ color: '#1e5bd8' })}>
              Phông xanh dương
            </button>
            {testing && (
              <button type="button" onClick={() => void pickFromCamera()}>
                Lấy màu từ máy ảnh
              </button>
            )}
          </div>
          <label>
            Độ nhạy: {gs.tolerance}
            <input type="range" min={0} max={100} value={gs.tolerance} onChange={(e) => set({ tolerance: Number(e.target.value) })} />
          </label>
          <label>
            Độ mịn viền: {gs.smoothness}
            <input type="range" min={0} max={100} value={gs.smoothness} onChange={(e) => set({ smoothness: Number(e.target.value) })} />
          </label>
          <p className="hint">
            Còn sót nền xanh thì tăng độ nhạy. Người bị thủng lỗ (áo, tóc mất) thì giảm độ nhạy. Viền răng cưa thì tăng độ mịn.
            Chỉnh khi có người đứng trước phông, đèn chiếu đều lên phông.
          </p>
          <div className="gs-bgs">
            {gs.backgrounds.map((b, i) => (
              <div key={b} className={`gs-bg ${testing && i === testBg ? 'on' : ''}`} onClick={() => setTestBg(i)}>
                {thumbs[b] ? <img src={thumbs[b]} alt="" /> : <span>…</span>}
                <button
                  type="button"
                  title="Bỏ ảnh nền này"
                  onClick={(e) => {
                    e.stopPropagation()
                    set({ backgrounds: gs.backgrounds.filter((x) => x !== b) })
                  }}
                >
                  ✕
                </button>
              </div>
            ))}
            <button
              type="button"
              className="gs-add"
              onClick={async () => {
                const got = await window.ronbooth.templates.pickBackgrounds()
                if (got.length) set({ backgrounds: [...gs.backgrounds, ...got] })
              }}
            >
              + Thêm ảnh nền
            </button>
          </div>
          <p className="hint">Ảnh nền nên cùng hướng với ô ảnh của khung (ngang hoặc dọc), cỡ từ 1800 px trở lên. Chưa có ảnh nền thì nền trắng.</p>
          <label>
            Chọn ảnh nền
            <select value={gs.pick} onChange={(e) => set({ pick: e.target.value as GreenScreen['pick'] })}>
              <option value="guest">Khách tự chọn ở màn xem lại</option>
              <option value="cycle">Tự đổi lần lượt mỗi lượt chụp</option>
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={testing} onChange={(e) => setTesting(e.target.checked)} />
            Xem thử với máy ảnh (bấm vào ảnh nền phía trên để đổi nền xem thử)
          </label>
          {testing && settings && (
            <div className="gs-test">
              <LiveView ref={live} settings={settings} chroma={testChroma} />
            </div>
          )}
        </>
      )}
    </fieldset>
  )
}
