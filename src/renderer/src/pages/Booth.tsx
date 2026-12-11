import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import QRCode from 'qrcode'
import type { BoothEvent, SessionRecord, Settings, ShareInfo, Template } from '@shared/types'
import LiveView, { type LiveViewHandle } from '../components/LiveView'
import TemplateThumb from '../components/TemplateThumb'
import { composePrint } from '../lib/compose'
import { useIdle } from '../lib/useIdle'

type Step = 'template' | 'shoot' | 'review' | 'done'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export default function Booth(): React.JSX.Element {
  const nav = useNavigate()
  const [settings, setSettings] = useState<Settings | null>(null)
  const [ev, setEv] = useState<BoothEvent | null>(null)
  const [templates, setTemplates] = useState<Template[]>([])
  const [tpl, setTpl] = useState<Template | null>(null)
  const [step, setStep] = useState<Step>('template')
  const [photos, setPhotos] = useState<string[]>([])
  const [count, setCount] = useState<number | null>(null)
  const [flash, setFlash] = useState(false)
  const [shotError, setShotError] = useState<string | null>(null)
  const [composite, setComposite] = useState<string | null>(null)
  const [copies, setCopies] = useState(1)
  const [busy, setBusy] = useState(false)
  const [record, setRecord] = useState<SessionRecord | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [share, setShare] = useState<ShareInfo | null>(null)
  const [printMsg, setPrintMsg] = useState<string | null>(null)
  const live = useRef<LiveViewHandle>(null)
  const shooting = useRef(false)

  const home = useCallback(() => nav('/'), [nav])
  useIdle(settings?.idleResetSec ?? 90, home, step !== 'shoot')

  useEffect(() => {
    void (async () => {
      const [s, e, all] = await Promise.all([
        window.ronbooth.settings.get(),
        window.ronbooth.events.current(),
        window.ronbooth.templates.list()
      ])
      setSettings(s)
      setEv(e)
      setCopies(e?.copies ?? 1)
      const list = e ? all.filter((t) => e.templateIds.includes(t.id)) : all
      setTemplates(list.length ? list : all)
      if (list.length === 1) {
        setTpl(list[0])
        setStep('shoot')
      }
    })()
  }, [])

  // Chụp lần lượt từng ô: đếm ngược, chớp sáng, chụp, nghỉ ngắn.
  const runShoot = useCallback(async () => {
    if (!tpl || shooting.current) return
    shooting.current = true
    setShotError(null)
    const shots: string[] = []
    setPhotos([])
    try {
      await sleep(800)
      for (let i = 0; i < tpl.slots.length; i++) {
        for (let n = ev?.countdownSec ?? 3; n > 0; n--) {
          setCount(n)
          await sleep(1000)
        }
        setCount(null)
        setFlash(true)
        const shot = await live.current!.capture()
        setTimeout(() => setFlash(false), 250)
        shots.push(shot)
        setPhotos([...shots])
        await sleep(1200)
      }
      setComposite(await composePrint(tpl, shots, ev))
      setStep('review')
    } catch (e) {
      setCount(null)
      setFlash(false)
      setShotError((e as Error).message)
    } finally {
      shooting.current = false
    }
  }, [tpl, ev])

  useEffect(() => {
    if (step === 'shoot' && settings) void runShoot()
  }, [step, settings, runShoot])

  const finish = async (print: boolean): Promise<void> => {
    if (!tpl || !ev || !composite || busy) return
    setBusy(true)
    try {
      const rec = await window.ronbooth.session.save({ eventId: ev.id, templateId: tpl.id, composite, photos })
      setRecord(rec)
      const [url, info] = await Promise.all([window.ronbooth.share.urlFor(rec.id), window.ronbooth.share.info()])
      setShare(info)
      setQr(url ? await QRCode.toDataURL(url, { margin: 1, width: 480 }) : null)
      if (print) {
        setPrintMsg('Đang in ảnh…')
        const r = await window.ronbooth.printer.print({ sessionId: rec.id, eventId: ev.id, copies })
        setPrintMsg(r.ok ? 'Ảnh đang được in, vui lòng chờ ở khay máy in' : `Không in được: ${r.error}`)
      } else setPrintMsg(null)
      setStep('done')
    } finally {
      setBusy(false)
    }
  }

  if (!settings) return <div className="screen center">Đang tải…</div>

  return (
    <div className="screen booth" style={{ ['--accent' as string]: ev?.accentColor ?? '#e8505b' }}>
      {step === 'template' && (
        <section className="step">
          <h2>Chọn khung ảnh</h2>
          <div className="tpl-grid">
            {templates.map((t) => (
              <button
                key={t.id}
                className="tpl-card"
                onClick={() => {
                  setTpl(t)
                  setStep('shoot')
                }}
              >
                <TemplateThumb template={t} event={ev} />
                <span>{t.name}</span>
              </button>
            ))}
          </div>
          <button className="ghost" onClick={home}>
            Quay lại
          </button>
        </section>
      )}

      {step === 'shoot' && tpl && (
        <section className="step shoot">
          <LiveView ref={live} settings={settings} className="big" />
          {count !== null && <div className="countdown">{count}</div>}
          {flash && <div className="flash" />}
          <div className="shot-strip">
            {tpl.slots.map((_, i) => (
              <div key={i} className={`shot ${photos[i] ? 'has' : ''}`}>
                {photos[i] ? <img src={photos[i]} alt="" /> : i + 1}
              </div>
            ))}
          </div>
          {shotError && (
            <div className="shot-error">
              <p>{shotError}</p>
              <button onClick={() => void runShoot()}>Thử lại</button>
              <button className="ghost" onClick={home}>
                Huỷ
              </button>
            </div>
          )}
        </section>
      )}

      {step === 'review' && tpl && composite && (
        <section className="step review">
          <img className="preview" src={composite} alt="" />
          <div className="actions">
            <h2>Ảnh của bạn đây!</h2>
            {settings.printer.enabled && (
              <div className="copies">
                <span>Số bản in</span>
                <button onClick={() => setCopies((c) => Math.max(1, c - 1))}>−</button>
                <b>{copies}</b>
                <button onClick={() => setCopies((c) => Math.min(10, c + 1))}>+</button>
              </div>
            )}
            {settings.printer.enabled && (
              <button className="primary" disabled={busy} onClick={() => void finish(true)}>
                In ảnh
              </button>
            )}
            <button disabled={busy} onClick={() => void finish(false)}>
              {settings.printer.enabled ? 'Không in, chỉ lấy ảnh' : 'Xong'}
            </button>
            <button
              className="ghost"
              disabled={busy}
              onClick={() => {
                setComposite(null)
                setStep('shoot')
              }}
            >
              Chụp lại
            </button>
          </div>
        </section>
      )}

      {step === 'done' && (
        <section className="step done">
          {composite && <img className="preview small" src={composite} alt="" />}
          <div className="actions">
            <h2>Cảm ơn bạn!</h2>
            {printMsg && <p>{printMsg}</p>}
            {qr ? (
              <>
                <img className="qr" src={qr} alt="QR" />
                <p>Quét mã để tải ảnh về điện thoại</p>
                {share?.wifiName && (
                  <p className="wifi">
                    Kết nối Wi‑Fi <b>{share.wifiName}</b>
                    {share.wifiPassword ? (
                      <>
                        {' '}
                        mật khẩu <b>{share.wifiPassword}</b>
                      </>
                    ) : null}{' '}
                    trước khi quét
                  </p>
                )}
              </>
            ) : (
              record && <p>Ảnh đã được lưu.</p>
            )}
            <button className="primary" onClick={home}>
              Xong
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
