import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import QRCode from 'qrcode'
import type { BoothEvent, SessionRecord, Settings, ShareInfo, Template } from '@shared/types'
import AlbumQr from '../components/AlbumQr'
import LiveView, { type LiveViewHandle } from '../components/LiveView'
import TemplateThumb from '../components/TemplateThumb'
import { composePrint } from '../lib/compose'
import { useIdle } from '../lib/useIdle'

type Step = 'template' | 'shoot' | 'upload' | 'review' | 'done'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export default function Booth(): React.JSX.Element {
  const nav = useNavigate()
  // Chế độ "in ảnh từ điện thoại": khách chọn khung, quét mã QR và gửi ảnh thay vì chụp.
  const phone = useSearchParams()[0].get('mode') === 'phone'
  const [uploadUrl, setUploadUrl] = useState<string | null>(null)
  const [uploadErr, setUploadErr] = useState<string | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [ev, setEv] = useState<BoothEvent | null>(null)
  const [templates, setTemplates] = useState<Template[]>([])
  const [tpl, setTpl] = useState<Template | null>(null)
  const [step, setStep] = useState<Step>('template')
  const [photos, setPhotos] = useState<string[]>([])
  // Ô đang chụp lại riêng (khách chạm một ảnh ở màn xem lại); null là chụp cả khung.
  const [redo, setRedo] = useState<number | null>(null)
  const photosRef = useRef<string[]>([])
  photosRef.current = photos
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
        setStep(phone ? 'upload' : 'shoot')
      }
    })()
  }, [])

  // Chụp lần lượt từng ô: đếm ngược, chớp sáng, chụp, nghỉ ngắn.
  // Khi chụp lại riêng một ô thì giữ nguyên các ảnh khác, chỉ thay ảnh của ô đó.
  const runShoot = useCallback(async () => {
    if (!tpl || shooting.current) return
    shooting.current = true
    setShotError(null)
    const only = redo !== null && redo < photosRef.current.length ? redo : null
    const shots: string[] = only !== null ? [...photosRef.current] : []
    if (only === null) setPhotos([])
    const order = only !== null ? [only] : tpl.slots.map((_, i) => i)
    try {
      await sleep(800)
      for (const i of order) {
        for (let n = ev?.countdownSec ?? 3; n > 0; n--) {
          setCount(n)
          await sleep(1000)
        }
        setCount(null)
        setFlash(true)
        const shot = await live.current!.capture()
        setTimeout(() => setFlash(false), 250)
        shots[i] = shot
        setPhotos([...shots])
        await sleep(1200)
      }
      setComposite(await composePrint(tpl, shots, ev))
      setRedo(null)
      setStep('review')
    } catch (e) {
      setCount(null)
      setFlash(false)
      setShotError((e as Error).message)
    } finally {
      shooting.current = false
    }
  }, [tpl, ev, redo])

  useEffect(() => {
    if (step === 'shoot' && settings) void runShoot()
  }, [step, settings, runShoot])

  // Mở hộp nhận ảnh khi vào bước gửi ảnh, đóng khi rời bước đó.
  useEffect(() => {
    if (step !== 'upload' || !tpl) return
    let alive = true
    const need = tpl.slots.length
    const got: string[] = []
    setPhotos([])
    setUploadErr(null)
    setUploadUrl(null)
    setQr(null)
    const off = window.ronbooth.upload.onPhoto((dataUrl) => {
      if (!alive || got.length >= need) return
      got.push(dataUrl)
      setPhotos([...got])
      // Có ảnh mới là khách vẫn đang dùng: báo cho bộ đếm "không thao tác" đếm lại từ đầu.
      window.dispatchEvent(new Event('keydown'))
      if (got.length === need) {
        void composePrint(tpl, got, ev).then((c) => {
          if (!alive) return
          setComposite(c)
          setStep('review')
        })
      }
    })
    void window.ronbooth.upload.start().then(async (url) => {
      if (!alive) return
      if (!url) return setUploadErr('Chưa bật chia sẻ QR hoặc máy chưa vào mạng Wi‑Fi. Vào Admin, mục Chia sẻ để bật.')
      setUploadUrl(url)
      setQr(await QRCode.toDataURL(url, { margin: 1, width: 480 }))
      setShare(await window.ronbooth.share.info())
    })
    return () => {
      alive = false
      off()
      void window.ronbooth.upload.stop()
    }
  }, [step, tpl, ev])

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
                  setStep(phone ? 'upload' : 'shoot')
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
              <div key={i} className={`shot ${photos[i] ? 'has' : ''} ${redo === i ? 'redo' : ''}`}>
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

      {step === 'upload' && tpl && (
        <section className="step upload">
          <div className="upload-qr">
            {qr ? <img className="qr" src={qr} alt="QR" /> : !uploadErr && <p>Đang mở mã QR…</p>}
          </div>
          <div className="actions">
            <h2>Quét mã để gửi ảnh</h2>
            {uploadErr ? (
              <p className="warn">{uploadErr}</p>
            ) : (
              <>
                <p>
                  Mở camera điện thoại, quét mã rồi chọn <b>{tpl.slots.length}</b> ảnh. Ảnh sẽ hiện ở đây và được ghép vào khung.
                </p>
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
                {uploadUrl && <p className="url">{uploadUrl}</p>}
              </>
            )}
            <div className="shot-strip static">
              {tpl.slots.map((_, i) => (
                <div key={i} className={`shot ${photos[i] ? 'has' : ''}`}>
                  {photos[i] ? <img src={photos[i]} alt="" /> : i + 1}
                </div>
              ))}
            </div>
            {templates.length > 1 && (
              <button className="ghost" onClick={() => setStep('template')}>
                Chọn khung khác
              </button>
            )}
            <button className="ghost" onClick={home}>
              Huỷ, về màn chờ
            </button>
          </div>
        </section>
      )}

      {step === 'review' && tpl && composite && (
        <section className="step review">
          <img className="preview" src={composite} alt="" />
          <div className="actions">
            <h2>Ảnh của bạn đây!</h2>
            {!phone && photos.length > 1 && (
              <div className="redo-pick">
                <p>Chưa ưng ảnh nào? Chạm vào ảnh đó để chụp lại</p>
                <div className="redo-strip">
                  {photos.map((src, i) => (
                    <button
                      key={i}
                      className="redo-shot"
                      disabled={busy}
                      onClick={() => {
                        setRedo(i)
                        setComposite(null)
                        setStep('shoot')
                      }}
                    >
                      <img src={src} alt={`Ảnh ${i + 1}`} />
                      <span>{i + 1}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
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
                setRedo(null)
                setComposite(null)
                setStep(phone ? 'upload' : 'shoot')
              }}
            >
              {phone ? 'Gửi ảnh khác' : photos.length > 1 ? 'Chụp lại tất cả' : 'Chụp lại'}
            </button>
            <button
              className="ghost"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Bỏ ảnh này và quay về màn chờ? Ảnh sẽ không được lưu.')) home()
              }}
            >
              Huỷ, về màn chờ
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
            {ev?.albumUrl && <AlbumQr url={ev.albumUrl} size={160} />}
            <button className="primary" onClick={home}>
              Xong
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
