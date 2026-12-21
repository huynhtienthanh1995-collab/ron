import { useEffect, useMemo, useState } from 'react'
import { buildReport, reportCsv, type EventReport } from '@shared/report'
import type { BoothEvent, SessionRecord, Template } from '@shared/types'

const fmtTime = (t?: number): string =>
  t ? new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '–'

/** Tab Báo cáo: tổng lượt chụp, số bản in theo sự kiện, khung, giờ. */
export function ReportTab(): React.JSX.Element {
  const [events, setEvents] = useState<BoothEvent[] | null>(null)
  const [reports, setReports] = useState<EventReport[]>([])
  const [pick, setPick] = useState<string>('all')
  const [msg, setMsg] = useState<string | null>(null)

  const load = async (): Promise<void> => {
    const [evs, tpls] = await Promise.all([window.ronbooth.events.list(), window.ronbooth.templates.list()])
    const lists: SessionRecord[][] = await Promise.all(evs.map((e) => window.ronbooth.session.list(e.id)))
    setEvents(evs)
    setReports(evs.map((e, i) => buildReport(e, lists[i], tpls as Template[])))
    const cur = await window.ronbooth.events.current()
    setPick((p) => (p === 'all' && cur ? cur.id : p))
  }
  useEffect(() => {
    void load()
  }, [])

  const shown = useMemo(() => (pick === 'all' ? reports : reports.filter((r) => r.eventId === pick)), [pick, reports])
  const total = useMemo(() => {
    const sum = (f: (r: EventReport) => number): number => shown.reduce((a, r) => a + f(r), 0)
    return {
      sessions: sum((r) => r.sessions),
      prints: sum((r) => r.prints),
      printedSessions: sum((r) => r.printedSessions),
      phone: sum((r) => r.phoneSessions),
      photos: sum((r) => r.photos)
    }
  }, [shown])
  const one = pick !== 'all' ? shown[0] : undefined
  const hours = useMemo(() => {
    const h = Array.from({ length: 24 }, (_, hour) => ({ hour, sessions: 0, prints: 0 }))
    for (const r of shown) r.byHour.forEach((x, i) => ((h[i].sessions += x.sessions), (h[i].prints += x.prints)))
    const used = h.filter((x) => x.sessions > 0)
    if (!used.length) return []
    return h.slice(used[0].hour, used[used.length - 1].hour + 1)
  }, [shown])
  const maxHour = Math.max(1, ...hours.map((h) => h.sessions))
  const templates = useMemo(() => {
    const m = new Map<string, { name: string; paper: string; sessions: number; prints: number }>()
    for (const r of shown)
      for (const t of r.byTemplate) {
        const x = m.get(t.templateId) ?? { name: t.name, paper: t.paper, sessions: 0, prints: 0 }
        x.sessions += t.sessions
        x.prints += t.prints
        m.set(t.templateId, x)
      }
    return [...m.values()].sort((a, b) => b.sessions - a.sessions)
  }, [shown])

  if (!events) return <div className="panel" />
  const pct = total.sessions ? Math.round((total.printedSessions / total.sessions) * 100) : 0
  return (
    <div className="panel report">
      <div className="row report-head">
        <h2>Báo cáo</h2>
        <select value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="all">Tất cả sự kiện</option>
          {events.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name} {e.date ? `(${e.date})` : ''}
            </option>
          ))}
        </select>
        <button className="ghost" onClick={() => void load()}>
          Làm mới
        </button>
        <button
          onClick={async () => {
            const name = one ? `Bao-cao-${one.eventName}.csv` : 'Bao-cao-RonBooth.csv'
            const p = await window.ronbooth.session.exportCsv(name, reportCsv(shown))
            setMsg(p ? `Đã lưu ${p}` : null)
          }}
        >
          Xuất Excel (CSV)
        </button>
      </div>
      {msg && <p className="hint">{msg}</p>}

      <div className="stat-grid">
        <div className="stat">
          <span>Lượt chụp</span>
          <b>{total.sessions}</b>
        </div>
        <div className="stat">
          <span>Số bản đã in</span>
          <b>{total.prints}</b>
          {one && one.printLimit > 0 && <small>Còn {Math.max(0, one.printLimit - one.prints)} / {one.printLimit} bản</small>}
        </div>
        <div className="stat">
          <span>Lượt có in</span>
          <b>{total.printedSessions}</b>
          <small>{pct}% số lượt</small>
        </div>
        <div className="stat">
          <span>Gửi từ điện thoại</span>
          <b>{total.phone}</b>
        </div>
        <div className="stat">
          <span>Ảnh đơn đã chụp</span>
          <b>{total.photos}</b>
        </div>
      </div>
      {one && (
        <p className="hint">
          Lượt đầu {fmtTime(one.firstAt)}, lượt cuối {fmtTime(one.lastAt)}. Số bản in tính cả bản in lại; khung 2x6 in trên giấy 4x6 cắt
          đôi nên số tờ giấy thực tế có thể ít hơn.
        </p>
      )}

      {pick === 'all' && (
        <>
          <h3>Theo sự kiện</h3>
          <table className="report-table">
            <thead>
              <tr>
                <th>Sự kiện</th>
                <th>Ngày</th>
                <th>Lượt chụp</th>
                <th>Bản in</th>
                <th>Điện thoại</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.eventId} onClick={() => setPick(r.eventId)}>
                  <td>{r.eventName}</td>
                  <td>{r.date}</td>
                  <td>{r.sessions}</td>
                  <td>{r.prints}</td>
                  <td>{r.phoneSessions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {templates.length > 0 && (
        <>
          <h3>Theo khung ảnh</h3>
          <table className="report-table">
            <thead>
              <tr>
                <th>Khung</th>
                <th>Khổ</th>
                <th>Lượt chụp</th>
                <th>Bản in</th>
              </tr>
            </thead>
            <tbody>
              {templates.map((t) => (
                <tr key={t.name}>
                  <td>{t.name}</td>
                  <td>{t.paper}</td>
                  <td>{t.sessions}</td>
                  <td>{t.prints}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {hours.length > 0 && (
        <>
          <h3>Theo giờ</h3>
          <div className="hour-chart">
            {hours.map((h) => (
              <div key={h.hour} className="hour-col" title={`${h.hour}h: ${h.sessions} lượt, ${h.prints} bản in`}>
                <span className="hour-val">{h.sessions || ''}</span>
                <div className="hour-bar" style={{ height: `${(h.sessions / maxHour) * 100}%` }} />
                <span className="hour-label">{h.hour}h</span>
              </div>
            ))}
          </div>
        </>
      )}
      {total.sessions === 0 && <p className="hint">Chưa có lượt chụp nào.</p>}
    </div>
  )
}
