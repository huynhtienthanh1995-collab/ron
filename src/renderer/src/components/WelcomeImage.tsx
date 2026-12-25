import { useEffect, useState } from 'react'
import type { BoothEvent } from '@shared/types'
import { WELCOME_DIM } from '@shared/remote-edit'

// Giữ ảnh đọc gần nhất, để mỗi lần khách chụp xong quay về màn chờ không chớp nền cũ. Đường dẫn đổi theo từng lần chọn ảnh.
let last: { path: string; src: string } | null = null

/** Ảnh nền màn chờ dạng data URL; null khi không đặt, đang đọc hoặc file không còn. */
export function useWelcomeImage(path: string | undefined): string | null {
  const [got, setGot] = useState(last)
  useEffect(() => {
    if (!path || last?.path === path) return setGot(last)
    let live = true
    void window.ronbooth.templates.readOverlay(path).then((src) => {
      if (!live || !src) return
      last = { path, src }
      setGot(last)
    })
    return () => {
      live = false
    }
  }, [path])
  return path && got?.path === path ? got.src : null
}

/** Ảnh phủ kín khung chứa, kèm lớp làm tối để đọc được chữ. */
export function WelcomeImage({ src, dim }: { src: string; dim: number | undefined }): React.JSX.Element {
  return (
    <div className="welcome-img">
      <img src={src} alt="" draggable={false} />
      <div style={{ opacity: (dim ?? WELCOME_DIM) / 100 }} />
    </div>
  )
}

/** Phần chọn ảnh nền màn chờ trong Admin → Sự kiện. */
export function WelcomeImageEditor({ value, onChange }: { value: BoothEvent; onChange: (patch: Partial<BoothEvent>) => void }): React.JSX.Element {
  const [err, setErr] = useState('')
  const path = value.welcomeImagePath
  const src = useWelcomeImage(path)
  const dim = value.welcomeDim ?? WELCOME_DIM
  return (
    <fieldset>
      <legend>Hình nền màn hình chờ</legend>
      {src && (
        <div className="welcome-preview" style={{ aspectRatio: `${window.screen.width} / ${window.screen.height}` }}>
          <WelcomeImage src={src} dim={dim} />
          {!value.welcomeHideText && <b>{value.name}</b>}
        </div>
      )}
      <div className="row">
        <button
          type="button"
          onClick={async () => {
            setErr('')
            try {
              const f = await window.ronbooth.templates.pickWelcome()
              if (f) onChange({ welcomeImagePath: f })
            } catch {
              setErr('Không đọc được ảnh này, chọn ảnh JPG hoặc PNG khác.')
            }
          }}
        >
          {path ? 'Đổi hình nền' : 'Chọn hình nền (JPG, PNG)'}
        </button>
        {path && (
          <button type="button" className="ghost" onClick={() => onChange({ welcomeImagePath: undefined })}>
            Về nền mặc định
          </button>
        )}
      </div>
      {err && <p className="warn-tag">{err}</p>}
      {path && (
        <>
          <label>
            Làm tối hình: {dim ? `${dim}%` : 'tắt'}
            <input type="range" min={0} max={80} step={5} value={dim} onChange={(e) => onChange({ welcomeDim: Number(e.target.value) })} />
          </label>
          <label className="check">
            <input type="checkbox" checked={!!value.welcomeHideText} onChange={(e) => onChange({ welcomeHideText: e.target.checked })} />
            Ẩn tên sự kiện và lời chào (khi hình đã có sẵn chữ; các nút dời xuống dưới)
          </label>
        </>
      )}
      <p className="hint">
        Hình phủ kín màn hình, phần dư bị cắt đều hai bên. Màn hình máy này: {window.screen.width}x{window.screen.height}, nên dùng hình cùng tỉ lệ.
      </p>
    </fieldset>
  )
}
