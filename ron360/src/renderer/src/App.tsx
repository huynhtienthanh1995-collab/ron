import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import './style.css'
import QRCode from 'qrcode'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EFFECTS, FRAMES, LOOKS, MOTIONS, type AppState, type CameraId, type Clip, type EventConfig, type LookId, type Template } from '@shared/types'
import { customTimeline, isMotion, makeTimeline, sourceNeeded, templateSec } from '@shared/timeline'
import { openGoproWifi } from './ble'
import { Editor } from './Editor'

const message = (e: unknown): string => String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
const fileName = (p?: string): string => p?.split(/[\\/]/).pop() ?? ''
const time = (t: number): string => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })

function Qr({ text, size }: { text: string; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    void QRCode.toCanvas(ref.current!, text, { width: size * 2, margin: 2 }).then(() => {
      ref.current!.style.width = ref.current!.style.height = `${size}px`
    })
  }, [text, size])
  return <canvas ref={ref} className="qr" />
}

/** Đường vận tốc của kiểu nhịp: nhô cao là nhanh, dưới vạch giữa là tua ngược. */
function Curve({ motion, templates }: { motion: string; templates: Template[] }) {
  const t = templates.find((x) => x.id === motion)
  const tl = t ? customTimeline(t, sourceNeeded(t)) : makeTimeline(isMotion(motion) ? motion : 'ramp', 10, 12)
  const pts = Array.from({ length: 81 }, (_, i) => `${i},${Math.min(35, Math.max(1, 18 - tl.speed((i / 80) * tl.duration) * 4)).toFixed(1)}`).join(' ')
  return (
    <svg viewBox="0 0 80 36" className="curve" aria-hidden="true">
      <line x1="0" y1="18" x2="80" y2="18" />
      <polyline points={pts} />
    </svg>
  )
}

export const motionName = (id: string, templates: Template[]): string =>
  MOTIONS.find((m) => m.id === id)?.name ?? templates.find((t) => t.id === id)?.name ?? 'Mẫu đã xoá'

export function App() {
  const [s, setS] = useState<AppState | null>(null)
  const [tab, setTab] = useState<'shoot' | 'edit' | 'event' | 'gear'>('shoot')
  const [guest, setGuest] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    void window.ron.state().then(setS)
    return window.ron.onState(setS)
  }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'F11') {
        e.preventDefault()
        void window.ron.fullscreen()
      }
      if (e.key === 'Escape') setGuest(false)
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [])
  if (!s) return null
  const event = s.events.find((e) => e.id === s.activeEventId)!
  const clips = s.clips.filter((c) => c.eventId === event.id)
  const run = (p: Promise<unknown>): void => {
    setErr('')
    p.catch((e) => setErr(message(e)))
  }
  if (guest) return <Guest s={s} event={event} clips={clips} onExit={() => setGuest(false)} />
  const clip = clips.find((c) => c.id === picked) ?? clips[0]
  const problem = err || s.rec.error

  return (
    <div className="app">
      <header>
        <strong>Ron360</strong>
        <nav>
          {([['shoot', 'Quay'], ['edit', 'Chỉnh nhịp'], ['event', 'Sự kiện'], ['gear', 'Thiết bị']] as const).map(([id, name]) => (
            <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{name}</button>
          ))}
        </nav>
        <CameraStatus s={s} run={run} />
        <button className="ghost" onClick={() => setGuest(true)}>Màn hình khách</button>
      </header>
      {problem && <div className="problem" role="alert">{problem}</div>}
      {tab === 'shoot' && (
        <main className="shoot">
          <Stage s={s} clip={clip} finder />
          <section className="panel">
            <h1>{event.title || 'Sự kiện chưa đặt tên'}</h1>
            <div className="actions">
              {s.rec.phase === 'countdown' ? (
                <button className="big stop" onClick={() => run(window.ron.cancel())}>Huỷ</button>
              ) : (
                <button className="big" disabled={!s.camera || (s.camera === 'phone' && !s.phone.ready) || s.rec.phase !== 'idle'} onClick={() => { setPicked(null); run(window.ron.record()) }}>
                  Quay {event.recordSec} giây
                </button>
              )}
              <button onClick={() => { setPicked(null); run(window.ron.importClip()) }}>Mở clip có sẵn</button>
            </div>
            {clip && <Detail key={clip.id} clip={clip} base={s.share.base} run={run} templates={s.templates} onRedo={() => setPicked(null)} onEdit={() => setTab('edit')} />}
            <h2>Clip đã quay</h2>
            {clips.length === 0 && <p className="dim">Chưa có clip nào. Nối iPhone hoặc GoPro ở mục Thiết bị rồi bấm Quay.</p>}
            <ul className="clips">
              {clips.map((c) => (
                <li key={c.id}>
                  <button className={c.id === clip?.id ? 'on' : ''} onClick={() => setPicked(c.id)}>
                    <b>{time(c.createdAt)}</b>
                    <span>{motionName(c.motion, s.templates)}, {LOOKS.find((l) => l.id === c.look)?.name.toLowerCase()}</span>
                    <em className={c.status}>{statusText(c)}</em>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </main>
      )}
      {tab === 'edit' && <Editor s={s} event={event} clips={clips} clip={clip} onClip={setPicked} run={run} onRendered={() => { setPicked(null); setTab('shoot') }} />}
      {tab === 'event' && <EventForm key={event.id} s={s} event={event} run={run} onEdit={() => setTab('edit')} />}
      {tab === 'gear' && <Gear s={s} run={run} />}
    </div>
  )
}

const statusText = (c: Clip): string =>
  ({ waiting: 'Chờ dựng', working: `Đang dựng ${Math.round(c.progress * 100)}%`, done: 'Xong', error: 'Lỗi' })[c.status]

const CAMERA: Record<CameraId, string> = { gopro: 'GoPro', phone: 'iPhone' }

function CameraStatus({ s, run }: { s: AppState; run: (p: Promise<unknown>) => void }) {
  if (!s.camera) return <span className="cam">Chưa nối máy quay</span>
  const pin = s.camera === 'phone' ? s.phone.battery : s.gopro.battery
  const note = s.camera === 'phone' && !s.phone.ready ? 'đang mở camera' : pin != null ? `pin ${pin}%` : 'sẵn sàng'
  if (s.phone.connected && s.gopro.connected) {
    return (
      <label className="cam ok">Quay bằng{' '}
        <select value={s.camera} onChange={(e) => run(window.ron.useCamera(e.target.value as CameraId))}>
          <option value="phone">iPhone</option><option value="gopro">GoPro</option>
        </select>{' '}{note}
      </label>
    )
  }
  return <span className="cam ok">{CAMERA[s.camera]} đã nối, {note}</span>
}

/** Hình ngắm từ iPhone, vài hình mỗi giây, để canh khung trên máy tính. */
function Finder({ corner }: { corner?: boolean }) {
  const ref = useRef<HTMLImageElement>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    let url = ''
    let quiet: number | undefined
    const off = window.ron.onPreview((b) => {
      const old = url
      url = URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))
      if (ref.current) ref.current.src = url
      URL.revokeObjectURL(old)
      setOn(true)
      clearTimeout(quiet)
      quiet = window.setTimeout(() => setOn(false), 3000)
    })
    return () => {
      off()
      clearTimeout(quiet)
      URL.revokeObjectURL(url)
    }
  }, [])
  return <img ref={ref} alt="Hình ngắm từ iPhone" className={corner ? 'finder corner' : 'finder'} hidden={!on} />
}

function Stage({ s, clip, finder }: { s: AppState; clip?: Clip; finder?: boolean }) {
  const { rec } = s
  return (
    <div className="stage">
      {rec.phase === 'countdown' ? <><Finder /><div className="count">{rec.left}</div></>
        : rec.phase === 'recording' ? <div className="msg"><i className="dot" /><b>{rec.left}</b>Đang quay</div>
        : rec.phase === 'transfer' ? <div className="msg">Đang nhận clip từ {s.camera ? CAMERA[s.camera] : 'máy quay'}<progress max={1} value={rec.progress} /></div>
        : clip?.output ? <video key={clip.id} src={`clip://v/${clip.id}`} autoPlay loop controls />
        : clip?.status === 'working' || clip?.status === 'waiting' ? <div className="msg">Đang dựng video<progress max={1} value={clip.progress} /></div>
        : <div className="msg dim">Video dựng xong sẽ hiện ở đây</div>}
      {rec.phase === 'idle' && finder && s.camera === 'phone' && <Finder corner={!!clip} />}
    </div>
  )
}

function Detail({ clip, base, run, templates, onRedo, onEdit }: { clip: Clip; base?: string; run: (p: Promise<unknown>) => void; templates: Template[]; onRedo: () => void; onEdit: () => void }) {
  const [motion, setMotion] = useState(isMotion(clip.motion) || templates.some((t) => t.id === clip.motion) ? clip.motion : 'ramp')
  const [look, setLook] = useState(clip.look)
  const busy = clip.status === 'working' || clip.status === 'waiting'
  return (
    <div className="detail">
      {clip.status === 'done' && (base
        ? <figure><Qr text={`${base}/v/${clip.id}`} size={150} /><figcaption>Quét để tải video</figcaption></figure>
        : <p className="dim">Máy tính chưa vào mạng nào nên chưa có mã QR.</p>)}
      <div>
        {clip.error && <p className="bad">{clip.error}</p>}
        {clip.note && <p className="note">{clip.note}</p>}
        {!busy && (
          <>
            <label>Kiểu nhịp<select value={motion} onChange={(e) => setMotion(e.target.value)}>{[...templates, ...MOTIONS].map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            <label>Màu<select value={look} onChange={(e) => setLook(e.target.value as LookId)}>{LOOKS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
            <div className="row">
              <button onClick={() => { onRedo(); run(window.ron.redo(clip.id, motion, look)) }}>Dựng lại</button>
              <button onClick={onEdit}>Chỉnh từng đoạn</button>
              {clip.output && <button onClick={() => run(window.ron.showFile(clip.id))}>Mở thư mục</button>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

function EventForm({ s, event, run, onEdit }: { s: AppState; event: EventConfig; run: (p: Promise<unknown>) => void; onEdit: () => void }) {
  const [ev, setEv] = useState(event)
  const custom = !isMotion(ev.motion)
  const set = (p: Partial<EventConfig>): void => {
    const n = { ...ev, ...p }
    setEv(n)
    run(window.ron.saveEvent(n))
  }
  const file = async (kind: 'image' | 'music', key: 'framePng' | 'logo' | 'music'): Promise<void> => {
    const f = await window.ron.pick(kind)
    if (f) set({ [key]: f })
  }
  const num = (key: 'recordSec' | 'outputSec' | 'countdown' | 'musicStart', min: number, max: number) => (
    <input type="number" min={min} max={max} defaultValue={ev[key]} onBlur={(e) => {
      const v = Math.min(max, Math.max(min, Math.round(Number(e.target.value)) || min))
      e.target.value = String(v)
      set({ [key]: v })
    }} />
  )
  const pickRow = (label: string, kind: 'image' | 'music', key: 'framePng' | 'logo' | 'music', empty: string) => (
    <div className="field"><span>{label}</span>
      <div className="row"><button onClick={() => run(file(kind, key))}>{ev[key] ? 'Đổi' : 'Chọn'}</button><span className="dim file">{fileName(ev[key]) || empty}</span>
        {ev[key] && <button className="ghost" onClick={() => set({ [key]: undefined })}>Bỏ</button>}</div>
    </div>
  )
  return (
    <main className="form">
      <div className="row top">
        <select value={event.id} onChange={(e) => run(window.ron.useEvent(e.target.value))} aria-label="Sự kiện đang chạy">
          {s.events.map((e) => <option key={e.id} value={e.id}>{e.title || 'Chưa đặt tên'}</option>)}
        </select>
        <button onClick={() => run(window.ron.newEvent())}>Thêm sự kiện</button>
      </div>
      <h2>Kiểu nhịp</h2>
      <div className="cards">
        {MOTIONS.map((m) => (
          <button key={m.id} className={ev.motion === m.id ? 'on' : ''} onClick={() => set({ motion: m.id })}><Curve motion={m.id} templates={[]} /><b>{m.name}</b><span>{m.hint}</span></button>
        ))}
        {s.templates.map((t) => (
          <button key={t.id} className={ev.motion === t.id ? 'on' : ''} onClick={() => set({ motion: t.id })}><Curve motion={t.id} templates={s.templates} /><b>{t.name}</b><span>Mẫu của bạn, {t.segments.length} đoạn, {templateSec(t).toFixed(1).replace('.', ',')} giây</span></button>
        ))}
        <button className="add" onClick={onEdit}><b>Tự chỉnh từng đoạn</b><span>Đặt tốc độ và hiệu ứng riêng cho mỗi đoạn</span></button>
      </div>
      {custom && <p className="dim">Mẫu của bạn tự mang hiệu ứng và thời lượng riêng, nên phần hiệu ứng và thời lượng thành phẩm bên dưới không áp dụng.</p>}
      <div className="cols">
        <section>
          <h2>Màu và hiệu ứng</h2>
          <div className="chips">{LOOKS.map((l) => <button key={l.id} className={ev.look === l.id ? 'on' : ''} onClick={() => set({ look: l.id })}>{l.name}</button>)}</div>
          <div className="checks">
            {EFFECTS.map((f) => (
              <label key={f.id}><input type="checkbox" disabled={custom} checked={ev.effects[f.id]} onChange={(e) => set({ effects: { ...ev.effects, [f.id]: e.target.checked } })} />{f.name}</label>
            ))}
          </div>
          <h2>Thời lượng</h2>
          <div className="grid">
            <Field label="Quay (giây)">{num('recordSec', 4, 30)}</Field>
            {!custom && <Field label="Video thành phẩm (giây)">{num('outputSec', 5, 30)}</Field>}
            <Field label="Đếm ngược (giây)">{num('countdown', 0, 10)}</Field>
            <Field label="Xoay hình">
              <select value={ev.rotate} onChange={(e) => set({ rotate: Number(e.target.value) as EventConfig['rotate'] })}>
                <option value={0}>Không xoay</option><option value={90}>Xoay phải 90°</option><option value={180}>Lộn ngược 180°</option><option value={270}>Xoay trái 90°</option>
              </select>
            </Field>
          </div>
        </section>
        <section>
          <h2>Khung và chữ</h2>
          <Field label="Tên sự kiện"><input value={ev.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Dòng nhỏ (ngày, địa điểm)"><input value={ev.subtitle} maxLength={60} onChange={(e) => set({ subtitle: e.target.value })} /></Field>
          <div className="chips">{FRAMES.map((f) => <button key={f.id} className={!ev.framePng && ev.frame === f.id ? 'on' : ''} onClick={() => set({ frame: f.id, framePng: undefined })}>{f.name}</button>)}</div>
          {pickRow('Khung riêng (PNG 1080x1920, nền trong)', 'image', 'framePng', 'Đang dùng khung có sẵn')}
          {pickRow('Logo ở trên (PNG)', 'image', 'logo', 'Chưa có')}
          <h2>Nhạc</h2>
          {pickRow('File nhạc', 'music', 'music', 'Video không tiếng')}
          {ev.music && <Field label="Bắt đầu nhạc từ giây">{num('musicStart', 0, 600)}</Field>}
        </section>
      </div>
    </main>
  )
}

function Gear({ s, run }: { s: AppState; run: (p: Promise<unknown>) => void }) {
  const [wifi, setWifi] = useState<{ ssid: string; password: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const ble = async (): Promise<void> => {
    setBusy(true)
    try {
      setWifi(await openGoproWifi())
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="form gear cols">
      <section>
        <h2>GoPro 11</h2>
        <p className={s.gopro.connected ? 'good' : 'dim'}>{s.gopro.connected ? 'Đã nối. App tự đặt máy quay 1080p, 120 hình/giây.' : s.gopro.error ?? 'App tự nhận ngay khi máy tính vào được Wi-Fi của GoPro.'}</p>
        <ol>
          <li>Trên GoPro: vuốt xuống, vào Preferences, Connections, Connect Device, Quik App.</li>
          <li>Bấm nút dưới đây để bật Wi-Fi của GoPro.</li>
          <li>Nối máy tính vào Wi-Fi đó bằng mật khẩu hiện ra.</li>
        </ol>
        <button disabled={busy} onClick={() => run(ble())}>{busy ? 'Đang tìm GoPro…' : 'Bật Wi-Fi GoPro qua Bluetooth'}</button>
        {wifi && <dl><dt>Tên Wi-Fi</dt><dd>{wifi.ssid}</dd><dt>Mật khẩu</dt><dd>{wifi.password}</dd></dl>}
        <p className="dim">Khi Wi-Fi đang nối GoPro, máy tính cần thêm dây mạng hoặc USB Wi-Fi thứ hai để khách quét mã tải video.</p>
      </section>
      <section>
        <h2>iPhone</h2>
        {s.share.phoneUrl ? (
          <>
            <p className={s.phone.connected ? 'good' : 'dim'}>{s.phone.connected ? `${s.phone.name} đã nối${s.phone.fps ? `, quay ${s.phone.fps} hình/giây` : ''}. Bấm Quay trên máy tính, clip tự sang.` : 'Mở app Ron360 trên iPhone, cho iPhone và máy tính vào chung Wi-Fi, rồi quét mã này một lần.'}</p>
            <Qr text={s.share.phoneUrl} size={200} />
            <p className="dim">Chỗ không có Wi-Fi: bật Điểm truy cập cá nhân trên iPhone rồi nối máy tính vào đó. iPhone chưa có app thì quét bằng Camera để gửi clip bằng tay.</p>
            <p className="dim">Địa chỉ máy tính: {s.share.ips.join(', ')}</p>
          </>
        ) : <p className="dim">Máy tính chưa vào mạng Wi-Fi hoặc mạng dây nào.</p>}
      </section>
      <section>
        <h2>Nơi lưu video</h2>
        <p className="file">{s.outputDir}</p>
        <button onClick={() => run(window.ron.pickFolder())}>Đổi thư mục</button>
      </section>
    </main>
  )
}

function Guest({ s, event, clips, onExit }: { s: AppState; event: EventConfig; clips: Clip[]; onExit: () => void }) {
  const done = clips.find((c) => c.status === 'done')
  const next = clips.find((c) => c.status === 'working' || c.status === 'waiting')
  return (
    <div className="guest">
      <Stage s={s} clip={done} />
      <aside>
        <h1>{event.title}</h1>
        {s.rec.phase === 'countdown' ? <p>Chuẩn bị tạo dáng nhé</p>
          : s.rec.phase !== 'idle' ? <p>Cứ tạo dáng thật vui</p>
          : done && s.share.base ? <><Qr text={`${s.share.base}/v/${done.id}`} size={300} /><p>Quét mã để tải video</p></>
          : <p>Bước lên bục để quay video 360</p>}
        {next && <p className="next">Video tiếp theo đang dựng, {Math.round(next.progress * 100)}%</p>}
      </aside>
      <button className="exit" onClick={onExit} aria-label="Thoát màn hình khách">Thoát</button>
    </div>
  )
}
