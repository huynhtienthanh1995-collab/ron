import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { accentVars } from '@shared/accent'
import { startFilter } from '@shared/filters'
import { paperLabel } from '@shared/layout'
import type { BoothEvent, Orientation, PhoneAlbumStatus, PhoneEvent, PhoneShot, SessionRecord, Settings, Template } from '@shared/types'
import TemplateThumb from '../components/TemplateThumb'
import { composeFinal, loadImage } from '../lib/compose'
import { friendlyError } from '../lib/errors'

/** Số ảnh hiện mỗi lần, và nhịp hỏi ảnh mới. */
const PAGE = 60
const POLL = 3000

/** Ảnh phủ kín tờ 4x6, chiều giấy theo chiều ảnh. */
const plainSheet = (orientation: Orientation): Template => ({
  id: '',
  name: 'Không khung',
  paper: '4x6',
  orientation,
  background: '#ffffff',
  slots: [{ x: 0, y: 0, w: 1, h: 1 }],
  showCaption: false
})
/** Khung '' là không khung: chiều tờ giấy chỉ biết được khi đã có ảnh. */
async function sheetFor(tpl: Template | null, photo: string): Promise<Template> {
  if (tpl) return tpl
  const img = await loadImage(photo)
  return plainSheet(img.naturalWidth > img.naturalHeight ? 'landscape' : 'portrait')
}

interface Job {
  key: number
  shots: PhoneShot[]
  tpl: Template | null
  ev: BoothEvent
  copies: number
  state: 'wait' | 'run' | 'ok' | 'bad'
  error?: string
  /** In ở máy nào, khi chia cho hai máy in A4. */
  note?: string
  /** Đã ghép và lưu, chỉ còn lệnh in: in lại thì không tạo thêm lượt mới. */
  rec?: SessionRecord
}

// Vài ảnh nhỏ tải cùng lúc, để ảnh to đang tải cho lệnh in không phải chờ.
let loading = 0
const waiting: (() => void)[] = []
async function thumbOf(id: string): Promise<string> {
  if (loading >= 4) await new Promise<void>((go) => waiting.push(go))
  loading++
  try {
    return await window.ronbooth.phoneAlbum.image(id, 'thumb')
  } finally {
    loading--
    waiting.shift()?.()
  }
}

function Thumb({ id, alt }: { id: string; alt: string }): React.JSX.Element {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let timer = 0
    const load = (): void =>
      void thumbOf(id).then(
        (u) => alive && setSrc(u),
        () => alive && (timer = window.setTimeout(load, 5000))
      )
    load()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [id])
  return src ? <img src={src} alt={alt} /> : <span className="ph" />
}

const timeOf = (t: number): string => new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })

/**
 * Bàn in: người ngồi máy tính mở một sự kiện trên web, ảnh app điện thoại vừa gửi lên tự hiện ra,
 * chọn ảnh, chọn khung rồi in. Tờ in tính vào sự kiện đang chạy trên máy này.
 */
export default function PrintDesk(): React.JSX.Element {
  const nav = useNavigate()
  const [st, setSt] = useState<PhoneAlbumStatus | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [ev, setEv] = useState<BoothEvent | null>(null)
  const [templates, setTemplates] = useState<Template[]>([])
  const [event, setEvent] = useState<string | null>(null)
  const loadStatus = useCallback(async () => setSt(await window.ronbooth.phoneAlbum.status()), [])

  useEffect(() => {
    const load = async (): Promise<void> => {
      const [s, e, all] = await Promise.all([window.ronbooth.settings.get(), window.ronbooth.events.current(), window.ronbooth.templates.list()])
      const own = e ? all.filter((t) => e.templateIds.includes(t.id)) : []
      setSettings(s)
      setEv(e)
      setTemplates(own)
    }
    void load()
    void loadStatus()
    return window.ronbooth.settings.onChanged(() => void load())
  }, [loadStatus])

  if (!st || !settings) return <div className="screen center">Đang tải…</div>
  const exit = (): void => void nav('/')
  return (
    <div className="screen desk" style={accentVars(ev?.accentColor) as React.CSSProperties}>
      {!ev ? (
        <div className="desk-card">
          <h2>Chưa chọn sự kiện trên máy này</h2>
          <p className="hint">Vào trang quản trị, mục Sự kiện, chọn sự kiện đang chạy để biết dùng khung nào và tính số tờ in vào đâu.</p>
          <button onClick={exit}>Về màn chờ</button>
        </div>
      ) : !st.signedIn ? (
        <SignIn name={st.name} onDone={() => void loadStatus()} onExit={exit} />
      ) : event ? (
        <Desk key={event} event={event} ev={ev} templates={templates} settings={settings} onSignedOut={() => void loadStatus()} onEvents={() => setEvent(null)} onExit={exit} />
      ) : (
        <Events
          last={st.event}
          onSignedOut={() => void loadStatus()}
          onExit={exit}
          onPick={(id) => {
            void window.ronbooth.phoneAlbum.choose(id)
            setSt({ ...st, event: id })
            setEvent(id)
          }}
        />
      )}
    </div>
  )
}

function SignIn({ name: last, onDone, onExit }: { name?: string; onDone: () => void; onExit: () => void }): React.JSX.Element {
  const [name, setName] = useState(last ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <form
      className="desk-card"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        const r = await window.ronbooth.phoneAlbum.login(name, password)
        setBusy(false)
        if (r) setErr(r)
        else onDone()
      }}
    >
      <h2>In ảnh từ app điện thoại</h2>
      <p className="hint">Đăng nhập bằng đúng tài khoản đang dùng trong app chụp ảnh trên điện thoại. Máy này nhớ đăng nhập 30 ngày.</p>
      <label>
        Tên đăng nhập
        <input value={name} autoFocus={!last} autoComplete="off" spellCheck={false} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Mật khẩu
        <input type="password" autoFocus={!!last} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {err && <p className="license-err" role="alert">{err}</p>}
      <button className="primary" disabled={busy || !name.trim() || !password}>
        {busy ? 'Đang đăng nhập…' : 'Đăng nhập'}
      </button>
      <button type="button" className="ghost" onClick={onExit}>
        Về màn chờ
      </button>
    </form>
  )
}

function Events({ last, onPick, onSignedOut, onExit }: { last?: string; onPick: (id: string) => void; onSignedOut: () => void; onExit: () => void }): React.JSX.Element {
  const [list, setList] = useState<PhoneEvent[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const r = await window.ronbooth.phoneAlbum.events()
      if (!r) return onSignedOut()
      setList(r)
      setErr(null)
    } catch (e) {
      setErr(friendlyError(e))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    void load()
    // Sự kiện vừa tạo trên điện thoại cũng tự hiện ra.
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [load])
  const sorted = useMemo(() => [...(list ?? [])].sort((a, b) => Number(b.id === last) - Number(a.id === last)), [list, last])
  return (
    <div className="desk-card wide">
      <h2>Chọn sự kiện đang chụp bằng điện thoại</h2>
      {err && <p className="license-err" role="alert">{err} Đang thử lại…</p>}
      {!list && !err && <p className="hint">Đang tải danh sách…</p>}
      {list?.length === 0 && <p className="hint">Chưa có sự kiện nào. Tạo sự kiện trong app điện thoại, danh sách này tự cập nhật.</p>}
      <div className="desk-events">
        {sorted.map((e) => (
          <button key={e.id} onClick={() => onPick(e.id)}>
            <b>{e.title || 'Sự kiện chưa đặt tên'}</b>
            <span>
              {e.count} ảnh{e.id === last ? ', mở lần trước' : ''}
            </span>
          </button>
        ))}
      </div>
      <div className="row between">
        <button className="ghost" onClick={onExit}>
          Về màn chờ
        </button>
        <button
          className="link"
          onClick={async () => {
            await window.ronbooth.phoneAlbum.logout()
            onSignedOut()
          }}
        >
          Đăng xuất
        </button>
      </div>
    </div>
  )
}

function Desk({
  event,
  ev,
  templates,
  settings,
  onSignedOut,
  onEvents,
  onExit
}: {
  event: string
  ev: BoothEvent
  templates: Template[]
  settings: Settings
  onSignedOut: () => void
  onEvents: () => void
  onExit: () => void
}): React.JSX.Element {
  const [title, setTitle] = useState('')
  const [items, setItems] = useState<PhoneShot[] | null>(null)
  const [total, setTotal] = useState(0)
  const [offline, setOffline] = useState<string | null>(null)
  const [picked, setPicked] = useState<PhoneShot[]>([])
  const [tplId, setTplId] = useState(templates[0]?.id ?? '')
  const [copies, setCopies] = useState(1)
  const [printed, setPrinted] = useState<Record<string, number>>({})
  const [jobs, setJobs] = useState<Job[]>([])
  /** Ảnh đã có lúc mở màn hình hoặc đã bấm vào; còn lại là ảnh mới. */
  const [seen, setSeen] = useState<Set<string> | null>(null)
  const want = useRef(PAGE)
  const lastTotal = useRef<number | null>(null)
  const poke = useRef<() => void>(() => undefined)

  const tpl = templates.find((t) => t.id === tplId) ?? null
  const per = tpl?.slots.length ?? 1

  // Hỏi ảnh mới liên tục, lần sau chỉ hỏi khi lần trước đã xong.
  useEffect(() => {
    let alive = true
    let timer = 0
    let busy = false
    let again = false
    const ask = async (): Promise<void> => {
      if (busy) return void (again = true)
      busy = true
      clearTimeout(timer)
      try {
        const r = await window.ronbooth.phoneAlbum.shots(event, want.current)
        if (!alive) return
        if (!r) return onSignedOut()
        // Ảnh mới chen lên đầu thì ảnh cũ đang hiện vẫn phải còn, kể cả ảnh đang chọn.
        if (lastTotal.current !== null && r.total > lastTotal.current) {
          want.current += r.total - lastTotal.current
          again = true
        }
        lastTotal.current = r.total
        setTitle(r.title)
        setTotal(r.total)
        setItems(r.items)
        setSeen((s) => s ?? new Set(r.items.map((x) => x.id)))
        setOffline(null)
      } catch (e) {
        if (alive) setOffline(friendlyError(e))
      } finally {
        busy = false
        if (alive) {
          timer = window.setTimeout(() => void ask(), again ? 0 : POLL)
          again = false
        }
      }
    }
    poke.current = () => void ask()
    void ask()
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event])

  const countPrinted = useCallback(async () => {
    const n: Record<string, number> = {}
    for (const s of await window.ronbooth.session.list(ev.id)) for (const id of s.phoneShots ?? []) n[id] = (n[id] ?? 0) + s.printed
    setPrinted(n)
  }, [ev.id])
  useEffect(() => void countPrinted(), [countPrinted])

  // In lần lượt từng tờ. Người dùng chọn tiếp ảnh khác được ngay trong lúc in.
  const line = useRef<Promise<void>>(Promise.resolve())
  const patch = (key: number, p: Partial<Job>): void => setJobs((l) => l.map((j) => (j.key === key ? { ...j, ...p } : j)))
  const run = async (job: Job): Promise<void> => {
    patch(job.key, { state: 'run', error: undefined })
    try {
      let { rec } = job
      if (!rec) {
        const photos: string[] = []
        for (const s of job.shots) photos.push(await window.ronbooth.phoneAlbum.image(s.id, 'full'))
        const sheet = await sheetFor(job.tpl, photos[0])
        const web = sheet.qr ? await window.ronbooth.share.reserveWeb().catch(() => null) : null
        const look = job.tpl ? { filter: startFilter(job.ev), beauty: job.ev.beauty } : {}
        const composite = await composeFinal(sheet, photos, job.ev, look, web?.url ?? null)
        rec = await window.ronbooth.session.save({
          eventId: job.ev.id,
          templateId: sheet.id,
          composite,
          photos,
          source: 'phone',
          kind: 'photo',
          webId: web?.webId,
          phoneShots: job.shots.map((s) => s.id),
          ...(job.tpl ? {} : { plain: sheet.orientation })
        })
        patch(job.key, { rec })
      }
      const r = await window.ronbooth.printer.print({ sessionId: rec.id, eventId: rec.eventId, copies: job.copies })
      patch(job.key, r.ok ? { state: 'ok', note: r.note } : { state: 'bad', error: r.error, copies: job.copies - (r.sent ?? 0) })
    } catch (e) {
      patch(job.key, { state: 'bad', error: friendlyError(e) })
    }
    await countPrinted()
  }
  const send = (list: Job[]): void => {
    for (const j of list) line.current = line.current.then(() => run(j))
  }
  const nextKey = useRef(1)
  const print = (): void => {
    const list: Job[] = []
    for (let i = 0; i < picked.length; i += per) list.push({ key: nextKey.current++, shots: picked.slice(i, i + per), tpl, ev, copies, state: 'wait' })
    // Tờ đã in xong thì chỉ giữ vài dòng gần nhất, tờ lỗi giữ tới khi in lại hoặc bỏ.
    setJobs((l) => [...list, ...l.filter((j, i) => j.state !== 'ok' || i < 5)])
    setPicked([])
    setCopies(1)
    send(list)
  }
  const retry = (j: Job): void => {
    patch(j.key, { state: 'wait', error: undefined })
    send([j])
  }

  const toggle = (x: PhoneShot): void => {
    setSeen((s) => new Set(s).add(x.id))
    setPicked((l) => (l.some((y) => y.id === x.id) ? l.filter((y) => y.id !== x.id) : [...l, x]))
  }
  const sheets = Math.ceil(picked.length / per)
  const short = sheets * per - picked.length
  const left = jobs.filter((j) => j.state !== 'ok').length
  const leave = (go: () => void) => (): void => {
    if (!left || window.confirm(`Còn ${left} tờ chưa in xong hoặc bị lỗi. Rời màn hình này?`)) go()
  }

  return (
    <>
      <header className="desk-head">
        <div>
          <h2>{title || 'Đang mở sự kiện…'}</h2>
          <p className="hint" role="status">
            {offline ? <span className="desk-off">{offline} Đang thử lại, ảnh đã hiện vẫn còn.</span> : items ? `${total} ảnh, ảnh mới từ điện thoại tự hiện ở đây` : 'Đang tải ảnh…'}
          </p>
        </div>
        <div className="row">
          <button className="ghost" onClick={leave(onEvents)}>
            Đổi sự kiện
          </button>
          <button className="ghost" onClick={leave(onExit)}>
            Về màn chờ
          </button>
        </div>
      </header>
      <div className="desk-body">
        <div className="desk-shots">
          {items?.length === 0 && <p className="gallery-empty">Chưa có ảnh nào. Chụp bằng app điện thoại, ảnh sẽ hiện ở đây.</p>}
          <div className="gallery-grid">
            {items?.map((x) => {
              const n = picked.findIndex((y) => y.id === x.id)
              return (
                <button key={x.id} className={`gallery-item ${n >= 0 ? 'on' : ''}`} aria-pressed={n >= 0} onClick={() => toggle(x)}>
                  <Thumb id={x.id} alt={x.name || `Ảnh lúc ${timeOf(x.at)}`} />
                  {n >= 0 && <span className="num">{n + 1}</span>}
                  {n < 0 && seen && !seen.has(x.id) && <span className="tag new">Mới</span>}
                  {printed[x.id] > 0 && <span className="tag">Đã in {printed[x.id]}</span>}
                  <span className="time">{timeOf(x.at)}</span>
                </button>
              )
            })}
          </div>
          {items && items.length < total && (
            <button
              className="more"
              onClick={() => {
                want.current = items.length + PAGE
                poke.current()
              }}
            >
              Xem thêm ({total - items.length})
            </button>
          )}
        </div>
        <aside className="desk-side">
          <label>
            Khung
            <select value={tpl?.id ?? ''} onChange={(e) => setTplId(e.target.value)}>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.slots.length} ảnh, {paperLabel(t.paper, t.orientation)})
                </option>
              ))}
              <option value="">Không khung, ảnh phủ kín tờ 4x6</option>
            </select>
          </label>
          <Preview tpl={tpl} ev={ev} shots={picked.slice((sheets - 1) * per)} />
          <p className="desk-count" role="status">
            {!picked.length ? (per > 1 ? `Bấm chọn ${per} ảnh cho mỗi tờ` : 'Bấm vào ảnh để chọn') : short ? `Đã chọn ${picked.length} ảnh, chọn thêm ${short} ảnh cho đủ tờ` : `Đã chọn ${picked.length} ảnh, in ${sheets} tờ`}
          </p>
          <div className="copies">
            <span>Số bản mỗi tờ</span>
            <button aria-label="Bớt một bản" onClick={() => setCopies((c) => Math.max(1, c - 1))}>
              −
            </button>
            <b>{copies}</b>
            <button aria-label="Thêm một bản" onClick={() => setCopies((c) => Math.min(10, c + 1))}>
              +
            </button>
          </div>
          {!settings.printer.enabled && <p className="license-err">Chức năng in đang tắt. Bật lại trong trang quản trị, mục Máy in.</p>}
          <button className="primary desk-go" disabled={!picked.length || short > 0 || !settings.printer.enabled} onClick={print}>
            {picked.length && !short ? `In ${sheets * copies} tờ` : 'In'}
          </button>
          {picked.length > 0 && (
            <button className="ghost" onClick={() => setPicked([])}>
              Bỏ chọn
            </button>
          )}
          {jobs.length > 0 && (
            <ul className="desk-jobs" aria-live="polite">
              {jobs.map((j) => (
                <li key={j.key} className={j.state}>
                  <span>
                    {j.shots.map((s) => s.name || timeOf(s.at)).join(', ')}
                    {j.copies > 1 ? ` (${j.copies} bản)` : ''}
                  </span>
                  <b>{{ wait: 'Đang chờ', run: 'Đang in…', ok: j.note ?? 'Đã gửi máy in', bad: j.error ?? 'Lỗi' }[j.state]}</b>
                  {j.state === 'bad' && (
                    <div className="row">
                      <button onClick={() => retry(j)}>In lại</button>
                      <button className="ghost" onClick={() => setJobs((l) => l.filter((x) => x.key !== j.key))}>
                        Bỏ
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="hint">
            Tính vào sự kiện "{ev.name}" trên máy này{ev.printLimit ? `, tối đa ${ev.printLimit} tờ` : ''}.
          </p>
        </aside>
      </div>
    </>
  )
}

/** Xem thử tờ đang chọn, dùng ảnh vừa cho nhanh. Ảnh gốc chỉ tải khi in. */
function Preview({ tpl, ev, shots }: { tpl: Template | null; ev: BoothEvent; shots: PhoneShot[] }): React.JSX.Element {
  const [view, setView] = useState<{ sheet: Template; photos: (string | null)[] } | null>(null)
  const cache = useRef(new Map<string, string>())
  const key = shots.map((s) => s.id).join()
  useEffect(() => {
    let alive = true
    void (async () => {
      const photos: (string | null)[] = []
      for (const s of shots) {
        let u = cache.current.get(s.id) ?? null
        if (!u) {
          u = await window.ronbooth.phoneAlbum.image(s.id, 'view').catch(() => null)
          if (!alive) return
          if (u) {
            if (cache.current.size > 20) cache.current.clear()
            cache.current.set(s.id, u)
          }
        }
        photos.push(u)
      }
      const sheet = photos[0] ? await sheetFor(tpl, photos[0]) : (tpl ?? plainSheet('portrait'))
      if (alive) setView({ sheet, photos: sheet.slots.map((_, i) => photos[i] ?? null) })
    })().catch(() => undefined)
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpl, key])
  return <div className="desk-preview">{view && <TemplateThumb template={view.sheet} event={ev} photos={view.photos} scale={0.4} filter={tpl ? startFilter(ev) : undefined} />}</div>
}
