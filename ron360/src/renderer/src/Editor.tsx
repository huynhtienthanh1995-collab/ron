import '@fontsource/great-vibes'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { EFFECTS, LIMITS, LOOKS, MOTIONS, NO_EFFECTS, type AppState, type Clip, type EventConfig, type MotionId, type Segment, type Template } from '@shared/types'
import { sourceNeeded, templateSec } from '@shared/timeline'
import { Engine, makePlan, type Plan } from './render/engine'
import { drawOverlay } from './render/overlay'

type Run = (p: Promise<unknown>) => void
const vi = (n: number, d = 1): string => String(Number(n.toFixed(d))).replace('.', ',')
const speedText = (v: number): string => (v === 0 ? 'Đứng hình' : `${v < 0 ? 'Lùi ' : ''}${vi(Math.abs(v), 2)}×`)
const round = (v: number, step: number): number => Math.round(v / step) / Math.round(1 / step)
/** Thanh kéo tốc độ chia đều theo số lần, nên khoảng chậm cũng dễ chỉnh như khoảng nhanh. */
const toSlider = (v: number): number => Math.log(v / LIMITS.minSpeed) / Math.log(LIMITS.maxSpeed / LIMITS.minSpeed)
const fromSlider = (x: number): number => {
  const v = LIMITS.minSpeed * (LIMITS.maxSpeed / LIMITS.minSpeed) ** x
  return round(v, v < 1 ? 0.01 : 0.05)
}

export function Editor({ s, event, clips, clip, onClip, run, onRendered }: {
  s: AppState; event: EventConfig; clips: Clip[]; clip?: Clip; onClip: (id: string) => void; run: Run; onRendered: () => void
}) {
  const [id, setId] = useState<string | undefined>(() => [clip?.motion, event.motion].find((m) => s.templates.some((t) => t.id === m)) ?? s.templates[0]?.id)
  const saved = s.templates.find((t) => t.id === id)
  const create = (from: MotionId): void => run(window.ron.newTemplate(from).then(setId))
  // Mẫu vừa tạo, danh sách mới chưa về kịp.
  if (!saved && id) return <main />
  if (!saved) {
    return (
      <main className="form">
        <h1>Tự chỉnh từng đoạn</h1>
        <p className="dim">Chọn một kiểu để bắt đầu. Sau đó bạn cắt đoạn, đổi tốc độ và hiệu ứng tuỳ ý.</p>
        <div className="cards">{MOTIONS.map((m) => <button key={m.id} onClick={() => create(m.id)}><b>{m.name}</b><span>{m.hint}</span></button>)}</div>
      </main>
    )
  }
  return (
    <Bench key={saved.id} s={s} event={event} clips={clips} clip={clip} onClip={onClip} run={run} onRendered={onRendered} saved={saved}
      onPick={setId} onCreate={create} />
  )
}

function Bench({ s, event, clips, clip, onClip, run, onRendered, saved, onPick, onCreate }: {
  s: AppState; event: EventConfig; clips: Clip[]; clip?: Clip; onClip: (id: string) => void; run: Run; onRendered: () => void
  saved: Template; onPick: (id: string | undefined) => void; onCreate: (from: MotionId) => void
}) {
  const [t, setT] = useState(saved)
  const [sel, setSel] = useState(0)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [seek, setSeek] = useState({ t: 0 })
  const [sure, setSure] = useState(false)
  const undo = useRef<Template[]>([])
  const pending = useRef<{ timer: number; t: Template } | null>(null)

  // Lưu sau khi ngừng kéo một chút, và lưu ngay khi rời màn hình.
  const flush = useCallback(async (): Promise<void> => {
    const p = pending.current
    if (!p) return
    clearTimeout(p.timer)
    pending.current = null
    await window.ron.saveTemplate(p.t)
  }, [])
  useEffect(() => () => void flush(), [flush])
  const put = (n: Template): void => {
    setT(n)
    clearTimeout(pending.current?.timer)
    pending.current = { t: n, timer: window.setTimeout(() => run(flush()), 300) }
  }
  const lastEdit = useRef({ what: '', at: 0 })
  /** Các lần kéo liên tiếp trên cùng một thanh gộp thành một bước hoàn tác. */
  const change = (what: string, n: Template): void => {
    const now = Date.now()
    if (lastEdit.current.what !== what || now - lastEdit.current.at > 800) undo.current = [...undo.current.slice(-49), t]
    lastEdit.current = { what, at: now }
    put(n)
  }
  const back = (): void => {
    const last = undo.current.pop()
    if (!last) return
    lastEdit.current = { what: '', at: 0 }
    put(last)
    setSel((x) => Math.min(x, last.segments.length - 1))
  }

  const segs = t.segments
  const at = Math.min(sel, segs.length - 1)
  const seg = segs[at]
  const total = templateSec(t)
  const starts = segs.map((_, i) => segs.slice(0, i).reduce((a, x) => a + x.sec, 0))
  const setSegs = (what: string, n: Segment[]): void => change(what, { ...t, segments: n })
  const setSeg = (what: string, i: number, p: Partial<Segment>): void => setSegs(`${what}${i}`, segs.map((x, k) => (k === i ? { ...x, ...p } : x)))
  const maxSec = (i: number): number => Math.min(LIMITS.maxSec, LIMITS.total - total + segs[i].sec)
  const goTo = (i: number): void => {
    setSel(i)
    // Đang dừng thì đứng qua khỏi chỗ chuyển, để thấy đúng hiệu ứng của đoạn này.
    setSeek({ t: starts[i] + (playing ? 0 : Math.min(0.2, segs[i].sec / 2)) })
  }
  const room = segs.length < LIMITS.segments
  /** Cắt tại vạch đang phát nếu vạch nằm trong đoạn này, không thì cắt giữa. */
  const split = (): void => {
    const here = time - starts[at]
    const cut = here >= LIMITS.minSec && seg.sec - here >= LIMITS.minSec ? round(here, 0.05) : seg.sec / 2
    setSegs('split', segs.flatMap((x, i) => (i === at ? [{ ...x, sec: cut }, { ...x, sec: x.sec - cut, fx: { ...x.fx, flash: false } }] : [x])))
    setSel(at + 1)
  }
  const move = (d: -1 | 1): void => {
    const n = [...segs]
    ;[n[at], n[at + d]] = [n[at + d], n[at]]
    setSegs('move', n)
    setSel(at + d)
  }
  const need = sourceNeeded(t)
  const dir = seg.speed === 0 ? 'stop' : seg.speed < 0 ? 'back' : 'go'
  const mag = Math.abs(seg.speed) || 1

  return (
    <main className="edit">
      <div className="look">
        {clip ? <Preview key={clip.id} clip={clip} event={event} t={t} playing={playing} seek={seek} onTime={setTime} /> : <div className="stage"><div className="msg dim">Quay hoặc mở một clip ở mục Quay để xem trước tại đây</div></div>}
        <div className="row play">
          <button onClick={() => setPlaying(!playing)} disabled={!clip}>{playing ? 'Tạm dừng' : 'Phát'}</button>
          <span className="dim">{vi(time)} / {vi(total)} giây</span>
          {clips.length > 1 && (
            <select value={clip?.id} onChange={(e) => onClip(e.target.value)} aria-label="Clip để xem trước">
              {clips.map((c) => <option key={c.id} value={c.id}>Clip {new Date(c.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</option>)}
            </select>
          )}
        </div>
      </div>

      <section className="bench">
        <div className="row">
          <select className="fit" value={t.id} onChange={(e) => onPick(e.target.value)} aria-label="Mẫu đang chỉnh">
            {s.templates.map((x) => <option key={x.id} value={x.id}>{x.id === t.id ? t.name || 'Chưa đặt tên' : x.name || 'Chưa đặt tên'}</option>)}
          </select>
          <select className="fit" value="" onChange={(e) => e.target.value === 'copy' ? run(flush().then(() => window.ron.copyTemplate(t.id)).then(onPick)) : onCreate(e.target.value as MotionId)} aria-label="Thêm mẫu mới">
            <option value="" disabled>Thêm mẫu mới…</option>
            <option value="copy">Chép mẫu này</option>
            {MOTIONS.map((m) => <option key={m.id} value={m.id}>Từ kiểu {m.name}</option>)}
          </select>
          <button className="ghost" disabled={!undo.current.length} onClick={back}>Hoàn tác</button>
          {sure ? <><button className="danger" onClick={() => {
            clearTimeout(pending.current?.timer)
            pending.current = null
            run(window.ron.deleteTemplate(t.id).then(() => onPick(s.templates.find((x) => x.id !== t.id)?.id)))
          }}>Xoá hẳn mẫu này</button><button className="ghost" onClick={() => setSure(false)}>Giữ lại</button></>
            : <button className="ghost" onClick={() => setSure(true)}>Xoá mẫu</button>}
        </div>

        <Track segs={segs} total={total} sel={at} time={time} max={maxSec} onSelect={goTo} onSize={(i, sec) => setSeg('sec', i, { sec })} onSeek={(x) => setSeek({ t: x })} />

        <div className="row tools">
          <button onClick={split} disabled={!room || seg.sec < 2 * LIMITS.minSec}>Cắt đôi</button>
          <button onClick={() => { setSegs('dup', segs.flatMap((x, i) => (i === at ? [x, { ...x, fx: { ...x.fx } }] : [x]))); setSel(at + 1) }} disabled={!room || total + seg.sec > LIMITS.total}>Nhân đôi đoạn</button>
          <button onClick={() => move(-1)} disabled={at === 0}>Dời lên trước</button>
          <button onClick={() => move(1)} disabled={at === segs.length - 1}>Dời ra sau</button>
          <button onClick={() => { setSegs('del', segs.filter((_, i) => i !== at)); setSel(Math.max(0, at - 1)) }} disabled={segs.length === 1}>Xoá đoạn</button>
        </div>

        <div className="seg">
          <h2>Đoạn {at + 1}</h2>
          <div className="chips" role="group" aria-label="Chiều chạy">
            <button className={dir === 'go' ? 'on' : ''} onClick={() => setSeg('dir', at, { speed: mag })}>Chạy tới</button>
            <button className={dir === 'back' ? 'on' : ''} onClick={() => setSeg('dir', at, { speed: -mag })}>Tua ngược</button>
            <button className={dir === 'stop' ? 'on' : ''} onClick={() => setSeg('dir', at, { speed: 0 })}>Đứng hình</button>
          </div>
          <div className="grid">
            <label className="slide"><span>Tốc độ <b>{speedText(seg.speed)}</b></span>
              <input type="range" min={0} max={1} step={0.005} disabled={dir === 'stop'} value={toSlider(mag)} aria-valuetext={speedText(seg.speed)}
                onChange={(e) => setSeg('speed', at, { speed: (dir === 'back' ? -1 : 1) * fromSlider(Number(e.target.value)) })} />
            </label>
            <label className="slide"><span>Kéo dài <b>{vi(seg.sec, 2)} giây</b></span>
              <input type="range" min={LIMITS.minSec} max={LIMITS.maxSec} step={0.1} value={seg.sec} onChange={(e) => setSeg('sec', at, { sec: Math.min(maxSec(at), Number(e.target.value)) })} />
            </label>
          </div>
          <div className="chips quick">
            {[0.25, 0.5, 1, 2, 4].map((v) => <button key={v} className={mag === v && dir !== 'stop' ? 'on' : ''} disabled={dir === 'stop'} onClick={() => setSeg('speed', at, { speed: dir === 'back' ? -v : v })}>{vi(v, 2)}×</button>)}
          </div>
          {dir !== 'stop' && mag < 0.25 && <p className="note">Chậm dưới 0,25× thì hình bắt đầu giật nhẹ, vì máy quay ghi 120 hình/giây.</p>}
          <h3>Hiệu ứng của đoạn này</h3>
          <div className="chips">
            {EFFECTS.map((f) => (
              <button key={f.id} aria-pressed={seg.fx[f.id]} className={seg.fx[f.id] ? 'on' : ''} onClick={() => setSeg('fx', at, { fx: { ...seg.fx, [f.id]: !seg.fx[f.id] } })}>{f.id === 'flash' ? 'Chớp sáng đầu đoạn' : f.name}</button>
            ))}
          </div>
          {seg.fx.blur && dir !== 'stop' && mag < 1.4 && <p className="note">Nhoè chuyển động chỉ thấy rõ ở đoạn nhanh, từ 1,5× trở lên.</p>}
          <h3>Màu của đoạn này</h3>
          <div className="chips">
            <button className={!seg.look ? 'on' : ''} onClick={() => setSeg('look', at, { look: undefined })}>Theo sự kiện</button>
            {LOOKS.map((l) => <button key={l.id} className={seg.look === l.id ? 'on' : ''} onClick={() => setSeg('look', at, { look: l.id })}>{l.name}</button>)}
          </div>
          <div className="row">
            <button className="ghost" onClick={() => setSegs('all', segs.map((x) => ({ ...x, look: seg.look, fx: { ...seg.fx } })))}>Dùng hiệu ứng và màu này cho mọi đoạn</button>
            <button className="ghost" onClick={() => setSeg('clear', at, { look: undefined, fx: { ...NO_EFFECTS } })}>Bỏ hết hiệu ứng đoạn này</button>
          </div>
        </div>

        <div className="grid whole">
          <label className="field"><span>Tên mẫu</span><input value={t.name} maxLength={40} onChange={(e) => change('name', { ...t, name: e.target.value })} /></label>
          <label className="slide"><span>Bỏ phần đầu clip gốc <b>{vi(t.trim)} giây</b></span>
            <input type="range" min={0} max={LIMITS.trim} step={0.1} value={t.trim} onChange={(e) => change('trim', { ...t, trim: Number(e.target.value) })} />
          </label>
        </div>
        <p className={need > event.recordSec + 0.05 ? 'note' : 'dim'}>
          Video ra dài {vi(total)} giây. Mẫu này dùng {vi(need)} giây clip gốc, sự kiện đang quay {event.recordSec} giây.
          {need > event.recordSec + 0.05 && ' Clip không đủ dài nên mọi đoạn sẽ tự chậm lại cho vừa.'}
        </p>
        <div className="row">
          {need > event.recordSec + 0.05 && need <= 30 && <button onClick={() => run(window.ron.saveEvent({ ...event, recordSec: Math.ceil(need - 0.05) }))}>Đổi sang quay {Math.ceil(need - 0.05)} giây</button>}
          <button className={event.motion === t.id ? '' : 'main'} disabled={event.motion === t.id} onClick={() => run(flush().then(() => window.ron.saveEvent({ ...event, motion: t.id })))}>{event.motion === t.id ? 'Sự kiện đang dùng mẫu này' : 'Dùng cho mọi clip của sự kiện'}</button>
          {clip && clip.status !== 'working' && clip.status !== 'waiting' && <button onClick={() => { onRendered(); run(flush().then(() => window.ron.redo(clip.id, t.id, clip.look))) }}>Dựng clip này</button>}
        </div>
      </section>
    </main>
  )
}

/** Thanh các đoạn: bề rộng là thời lượng, chiều cao cột là tốc độ. Kéo mép phải để đổi thời lượng. */
function Track({ segs, total, sel, time, max, onSelect, onSize, onSeek }: {
  segs: Segment[]; total: number; sel: number; time: number; max: (i: number) => number
  onSelect: (i: number) => void; onSize: (i: number, sec: number) => void; onSeek: (t: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ i: number; x: number; sec: number; per: number; max: number } | null>(null)
  const down = (e: PointerEvent, i: number): void => {
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    // Giữ tỉ lệ lúc bắt đầu kéo, để tay kéo tới đâu đoạn dài tới đó.
    drag.current = { i, x: e.clientX, sec: segs[i].sec, per: total / ref.current!.clientWidth, max: max(i) }
  }
  const moveTo = (e: PointerEvent): void => {
    const d = drag.current
    if (d) onSize(d.i, Math.min(d.max, Math.max(LIMITS.minSec, round(d.sec + (e.clientX - d.x) * d.per, 0.1))))
  }
  const key = (e: KeyboardEvent, i: number): void => {
    const step = e.key === 'ArrowRight' ? 0.1 : e.key === 'ArrowLeft' ? -0.1 : 0
    if (step) onSize(i, Math.min(max(i), Math.max(LIMITS.minSec, round(segs[i].sec + step, 0.1))))
  }
  return (
    <div className="track">
      <input type="range" className="scrub" min={0} max={total} step={0.01} value={Math.min(time, total)} onChange={(e) => onSeek(Number(e.target.value))} aria-label="Vị trí xem trước" />
      <div className="segs" ref={ref}>
        {segs.map((x, i) => (
          <div key={i} className={`block${i === sel ? ' on' : ''}${x.speed < 0 ? ' back' : ''}`} style={{ width: `${(x.sec / total) * 100}%` }}>
            <button onClick={() => onSelect(i)} aria-label={`Đoạn ${i + 1}, ${speedText(x.speed)}, ${vi(x.sec, 2)} giây`} aria-pressed={i === sel}>
              <i style={{ height: x.speed === 0 ? '3px' : `${12 + 88 * toSlider(Math.min(LIMITS.maxSpeed, Math.max(LIMITS.minSpeed, Math.abs(x.speed))))}%` }} />
              <b>{x.speed === 0 ? 'Đứng' : `${x.speed < 0 ? '◂ ' : ''}${vi(Math.abs(x.speed), 2)}×`}</b>
              <span>{vi(x.sec, 1)}s</span>
            </button>
            <div className="grip" role="slider" tabIndex={0} aria-label={`Thời lượng đoạn ${i + 1}`} aria-valuenow={x.sec} aria-valuemin={LIMITS.minSec} aria-valuemax={max(i)}
              onPointerDown={(e) => down(e, i)} onPointerMove={moveTo} onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)} onKeyDown={(e) => key(e, i)} />
          </div>
        ))}
        <div className="head" style={{ left: `${Math.min(100, (time / total) * 100)}%` }} />
      </div>
    </div>
  )
}

const W = 360
const H = 640
const FPS = 30

function Preview({ clip, event, t, playing, seek, onTime }: {
  clip: Clip; event: EventConfig; t: Template; playing: boolean; seek: { t: number }; onTime: (t: number) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [src, setSrc] = useState<{ key: string; count: number; fps: number } | null>(null)
  const [engine, setEngine] = useState<Engine | null>(null)
  const [err, setErr] = useState('')
  const look = clip.look
  const plan = useMemo(() => src && makePlan({ motion: t.id, look, effects: event.effects }, t, { count: src.count, fps: src.fps, outFps: FPS, outSec: 0 }), [src, t, look, event.effects])
  const live = useRef<{ plan: Plan | null; playing: boolean; pos: number; dirty: boolean }>({ plan: null, playing, pos: 0, dirty: true })
  live.current.playing = playing
  if (live.current.plan !== plan) Object.assign(live.current, { plan, dirty: true })
  useEffect(() => { Object.assign(live.current, { pos: seek.t, dirty: true }) }, [seek])
  const tell = useRef(onTime)
  tell.current = onTime

  useEffect(() => {
    let gone = false
    window.ron.openPreview(clip.id).then((r) => { if (!gone) setSrc(r) }, (e) => { if (!gone) setErr(String(e instanceof Error ? e.message : e).replace(/^.*?Error: /, '')) })
    return () => { gone = true }
  }, [clip.id])

  useEffect(() => {
    if (!src) return
    let en: Engine
    try {
      en = new Engine(canvas.current!, W, H, (i) => window.ron.previewFrame(src.key, i), 120)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      return
    }
    setEngine(en)
    let stop = false
    let last = performance.now()
    const loop = async (): Promise<void> => {
      while (!stop) {
        const now = await new Promise<number>(requestAnimationFrame)
        const l = live.current
        // Giờ của khung hình đầu có thể sớm hơn lúc bắt đầu, nên chặn không cho âm.
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000))
        last = now
        if (stop || !l.plan || (!l.playing && !l.dirty)) continue
        const dur = l.plan.tl.duration
        if (l.playing) l.pos = l.pos + dt >= dur ? 0 : l.pos + dt
        l.pos = Math.min(l.pos, dur)
        l.dirty = false
        const n = Math.min(l.plan.frames.length - 1, Math.floor(l.pos * FPS))
        try {
          await en.draw(l.plan, n, l.playing ? 8 : 1)
        } catch (e) {
          if (!stop) setErr(e instanceof Error ? e.message : String(e))
          return
        }
        if (!stop) tell.current(l.pos)
      }
    }
    void loop()
    return () => {
      stop = true
      setEngine(null)
      en.close()
    }
  }, [src])

  useEffect(() => {
    if (!engine) return
    let gone = false
    window.ron.overlay(event.id)
      .then((o) => drawOverlay({ title: event.title, subtitle: event.subtitle, frame: event.frame }, 1080, 1920, o.framePng, o.logo))
      .then((c) => {
        if (gone) return
        // Thu nhỏ trước cho chữ và viền mảnh không bị răng cưa.
        const small = document.createElement('canvas')
        small.width = W
        small.height = H
        const g = small.getContext('2d')!
        g.imageSmoothingQuality = 'high'
        g.drawImage(c, 0, 0, W, H)
        engine.setOverlay(small)
        live.current.dirty = true
      }, (e) => { if (!gone) setErr(e instanceof Error ? e.message : String(e)) })
    return () => { gone = true }
  }, [engine, event.id, event.title, event.subtitle, event.frame, event.framePng, event.logo])

  return (
    <div className="stage">
      <canvas ref={canvas} width={W} height={H} className="preview" />
      {(err || !src) && <div className="msg cover">{err || 'Đang mở clip để xem trước'}</div>}
    </div>
  )
}
