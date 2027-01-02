import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { accentVars } from '@shared/accent'
import { AI_TRIES, aiCharactersFor, type AiStatus, type BoothEvent, type SessionRecord, type Settings, type ShareInfo, type Template, type UploadLink, type WebReserve } from '@shared/types'
import AiDress from '../components/AiDress'
import LiveView, { type FrameOverlay, type LiveViewHandle } from '../components/LiveView'
import TemplateThumb from '../components/TemplateThumb'
import ToneEditor, { isEdited } from '../components/ToneEditor'
import { ShareButtons } from '../components/ShareButtons'
import { composeFinal, loadImage } from '../lib/compose'
import { buildGif } from '../lib/gif'
import { buildFrameGif, wantsFrameGif } from '../lib/frame-gif'
import { gifQr, sessionQr } from '../lib/qr'
import { rotateDataUrl } from '../lib/rotate'
import { friendlyError } from '../lib/errors'
import { designSize, photoRect } from '@shared/layout'
import { liveTurn } from '@shared/turn'
import type { KeyOptions } from '@shared/chroma'
import { FILTERS, filterCss, startFilter } from '@shared/filters'
import { NO_TONE, type Tone } from '@shared/tone'
import { useIdle } from '../lib/useIdle'

type Step = 'template' | 'shoot' | 'upload' | 'review' | 'done'

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export default function Booth(): React.JSX.Element {
  const nav = useNavigate()
  // Chế độ "in ảnh từ điện thoại": khách chọn khung, quét mã QR và gửi ảnh thay vì chụp.
  const mode = useSearchParams()[0].get('mode')
  const phone = mode === 'phone'
  // Ảnh động: GIF (vài tấm nối nhau) hoặc Boomerang (clip ngắn chạy tới rồi lui), không dùng khung in.
  const motion: 'gif' | 'boomerang' | null = mode === 'gif' || mode === 'boomerang' ? mode : null
  const [uploadLink, setUploadLink] = useState<UploadLink | null>(null)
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
  // Khách bấm Huỷ hoặc rời màn hình: dừng vòng chụp.
  const aborted = useRef(false)
  useEffect(() => () => void (aborted.current = true), [])
  // Canh dáng: chụp theo khung thì khách xem live view thoải mái, chạm màn hình mới bắt đầu đếm ngược.
  const [started, setStarted] = useState(false)
  const posing = step === 'shoot' && !motion && !started
  const poseSince = useRef(0)
  const [cheese, setCheese] = useState(false)
  // Ảnh vừa chụp, hiện to trong vài giây cho khách xem.
  const [justShot, setJustShot] = useState<string | null>(null)
  // Ô đang chụp, để cắt hình xem trước đúng tỉ lệ ô đó.
  const [curSlot, setCurSlot] = useState(0)
  // Ảnh khung PNG của khung đang chọn, phủ lên hình xem trước để khách canh dáng.
  const [frameImg, setFrameImg] = useState<HTMLImageElement | null>(null)
  const [cheeseImg, setCheeseImg] = useState<string | null>(null)
  const [filter, setFilter] = useState('none')
  // Chỉnh sáng, màu, da và trang điểm sau khi chụp, theo từng ảnh. `quick` là ảnh ghép xem nhanh lúc đang kéo.
  const [tones, setTones] = useState<Tone[]>([])
  const [toning, setToning] = useState(false)
  const [quick, setQuick] = useState<string | null>(null)
  // Ảnh xem nhanh ít điểm ảnh hơn: giữ đúng bề ngang đang hiện để ảnh không nhảy cỡ.
  const shownRef = useRef<HTMLImageElement>(null)
  const shownW = useRef<number | undefined>(undefined)
  // Phông xanh: ảnh nền đã tải và nền đang chọn.
  const [bgs, setBgs] = useState<HTMLImageElement[]>([])
  const [bgIdx, setBgIdx] = useState(0)
  const [recomposing, setRecomposing] = useState(false)
  const [motionMsg, setMotionMsg] = useState<string | null>(null)
  const [qrNote, setQrNote] = useState<string | null>(null)
  const [online, setOnline] = useState(false)
  // GIF ghép từ các ảnh của khung: 'wait' là đang tạo ở nền.
  const [frameGif, setFrameGif] = useState<string | 'wait' | null>(null)
  const [frameGifQr, setFrameGifQr] = useState<string | null>(null)

  // Hoá trang AI. Ảnh gốc (kèm mức sáng, màu đã chỉnh) của ô đã thay bằng ảnh AI được giữ lại để đổi về và lưu cùng lượt chụp.
  const [ai, setAi] = useState<AiStatus | null>(null)
  const [aiOpen, setAiOpen] = useState(false)
  const [aiAgreed, setAiAgreed] = useState(false)
  const [aiMade, setAiMade] = useState(0)
  const [originals, setOriginals] = useState<Record<number, { image: string; tone: Tone }>>({})

  const gs = ev?.greenScreen
  const chromaOn = !!gs?.enabled && !phone && !motion
  const chromaFor = (i: number): (KeyOptions & { bg: HTMLImageElement | null }) | undefined =>
    chromaOn && gs ? { color: gs.color, tolerance: gs.tolerance, smoothness: gs.smoothness, bg: bgs[i] ?? null } : undefined
  const liveChroma = useMemo(
    () => (chromaOn && gs ? { color: gs.color, tolerance: gs.tolerance, smoothness: gs.smoothness, bg: bgs[bgIdx] ?? null } : null),
    [chromaOn, gs, bgs, bgIdx]
  )

  const home = useCallback(() => nav('/'), [nav])

  // Mã trang web giữ trước cho lượt này để in QR lên ảnh. Chụp lại hay đổi bộ lọc vẫn dùng một mã; mỗi lần vào màn chụp một mã mới.
  const reserved = useRef<Promise<WebReserve | null> | null>(null)
  const reserveWeb = (t: Template): Promise<WebReserve | null> => {
    if (!t.qr) return Promise.resolve(null)
    return (reserved.current ??= window.ronbooth.share.reserveWeb().catch(() => null))
  }
  const printUrl = async (t: Template): Promise<string | null> => (await reserveWeb(t))?.url ?? null
  // Hỏi ngay khi có khung: lúc chụp xong đã có sẵn mã, khách không phải chờ.
  useEffect(() => {
    if (tpl) void reserveWeb(tpl)
  }, [tpl])
  useIdle(settings?.idleResetSec ?? 90, home, step !== 'shoot' || posing)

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
      setFilter(startFilter(e))
      // Ảnh khách gửi từ điện thoại không hoá trang được: không biết người trong ảnh có đồng ý không.
      if (e?.aiMode && !e.greenScreen?.enabled && !phone && !motion) {
        void window.ronbooth.ai.status().then((st) => {
          if (!st.ready) console.warn('[ai] chưa dùng được:', st.error)
          const characters = aiCharactersFor(st.characters, e.aiPick)
          setAi({ ...st, characters, ready: st.ready && (characters.length > 0 || !!e.aiFreeText) })
        })
      }
      const gs = e?.greenScreen
      if (gs?.enabled && !phone && !motion) {
        const imgs = (
          await Promise.all(
            gs.backgrounds.map(async (b) => {
              const u = await window.ronbooth.templates.readOverlay(b)
              return u ? loadImage(u).catch(() => null) : null
            })
          )
        ).filter((x): x is HTMLImageElement => !!x)
        setBgs(imgs)
        if (gs.pick === 'cycle' && imgs.length) {
          const k = `ronbooth-gs-${e!.id}`
          const n = Number(localStorage.getItem(k) ?? '0')
          setBgIdx(n % imgs.length)
          localStorage.setItem(k, String(n + 1))
        }
      }
      if (e?.cheeseImagePath) setCheeseImg(await window.ronbooth.templates.readOverlay(e.cheeseImagePath))
      if (motion) {
        setStep('shoot')
        return
      }
      const list = e ? all.filter((t) => e.templateIds.includes(t.id)) : all
      setTemplates(list.length ? list : all)
      if (list.length === 1) {
        setTpl(list[0])
        setStep(phone ? 'upload' : 'shoot')
      }
    })()
  }, [])

  const framePath = phone || motion || !ev || ev.shootFrame === false ? undefined : tpl?.overlayPath
  useEffect(() => {
    setFrameImg(null)
    if (!framePath) return
    let alive = true
    void window.ronbooth.templates
      .readOverlay(framePath)
      .then((u) => (u ? loadImage(u) : null))
      .then((img) => alive && setFrameImg(img))
      .catch((e) => console.warn('[khung] không đọc được ảnh khung:', e))
    return () => {
      alive = false
    }
  }, [framePath])
  const frameOverlay = useMemo((): FrameOverlay | null => {
    const slot = tpl?.slots[curSlot]
    if (!frameImg || !tpl || !slot) return null
    const d = designSize(tpl.paper, tpl.orientation)
    // Khung một ảnh hiện trọn cả tờ như lúc in; khung nhiều ảnh thì phóng to ô đang chụp cho khách dễ canh.
    return { img: frameImg, ...d, rect: photoRect(slot, d.width, d.height, true), page: tpl.slots.length === 1 ? tpl.background : undefined }
  }, [frameImg, tpl, curSlot])

  // Chụp lần lượt từng ô: đếm ngược, chớp sáng, chụp, nghỉ ngắn.
  // Khi chụp lại riêng một ô thì giữ nguyên các ảnh khác, chỉ thay ảnh của ô đó.
  const runShoot = useCallback(async () => {
    if (!tpl || shooting.current) return
    shooting.current = true
    setShotError(null)
    const only = redo !== null && redo < photosRef.current.length ? redo : null
    const shots: string[] = only !== null ? [...photosRef.current] : []
    if (only === null) setPhotos([])
    setOriginals((o) => (only === null ? {} : Object.fromEntries(Object.entries(o).filter(([k]) => Number(k) !== only))))
    // Ảnh chụp lại bắt đầu từ màu gốc, các ảnh khác giữ mức đã chỉnh.
    const kept = only === null ? [] : tones.map((t, i) => (i === only ? NO_TONE : t))
    setTones(kept)
    const order = only !== null ? [only] : tpl.slots.map((_, i) => i)
    const stop = (): boolean => aborted.current
    try {
      for (const i of order) {
        setCurSlot(i)
        for (let n = ev?.countdownSec ?? 3; n > 0; n--) {
          if (stop()) return
          setCount(n)
          await sleep(1000)
        }
        if (stop()) return
        setCount(null)
        if (ev?.shootFlash !== false) {
          setFlash(true)
          setTimeout(() => setFlash(false), 250)
        }
        setCheese(true)
        let shot: string
        try {
          shot = await live.current!.capture()
        } catch (err) {
          // Máy không lấy nét được (thiếu sáng, chụp vào mảng trơn): thử lại ngay một lần.
          if (!/lấy nét|focus/i.test(String((err as Error).message)) || stop()) throw err
          await sleep(400)
          shot = await live.current!.capture()
        }
        setCheese(false)
        if (stop()) return
        shots[i] = shot
        setPhotos([...shots])
        const hold = Math.max(0, Math.min(10, ev?.reviewSec ?? 2))
        if (hold > 0) {
          setJustShot(shot)
          await sleep(hold * 1000)
          setJustShot(null)
          if (stop()) return
          await sleep(300)
        } else await sleep(1200)
      }
      setComposite(await composeFinal(tpl, shots, ev, { filter, beauty: ev?.beauty, tones: kept, chroma: chromaFor(bgIdx) }, await printUrl(tpl)))
      setRedo(null)
      setStep('review')
    } catch (e) {
      setCount(null)
      setFlash(false)
      setCheese(false)
      setJustShot(null)
      setShotError(friendlyError(e))
    } finally {
      shooting.current = false
    }
    // filter cố ý không đưa vào: đổi bộ lọc ở màn xem lại không được chụp lại.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tpl, ev, redo, filter, bgs, bgIdx])

  // GIF: 4 tấm cách nhau ngắn. Boomerang: quay liên tục ~1,6 giây từ live view.
  const runMotion = useCallback(async () => {
    if (!motion || shooting.current) return
    shooting.current = true
    setShotError(null)
    setPhotos([])
    const stop = (): boolean => aborted.current
    const snap = async (): Promise<string> => {
      for (let k = 0; k < 30; k++) {
        const f = live.current?.snapshot()
        if (f) return f
        await sleep(100)
      }
      throw new Error('Chưa có hình từ máy ảnh')
    }
    try {
      // Chờ live view có hình rồi mới đếm ngược (gphoto2 mất vài giây để mở).
      for (let k = 0; k < 150 && !live.current?.snapshot(); k++) {
        if (stop()) return
        await sleep(100)
      }
      await sleep(800)
      const frames: string[] = []
      const shots = motion === 'gif' ? 4 : 1
      for (let k = 0; k < shots; k++) {
        const from = k === 0 ? (ev?.countdownSec ?? 3) : 2
        for (let n = from; n > 0; n--) {
          if (stop()) return
          setCount(n)
          await sleep(k === 0 ? 1000 : 700)
        }
        if (stop()) return
        setCount(null)
        if (motion === 'gif') {
          if (ev?.shootFlash !== false) {
            setFlash(true)
            setTimeout(() => setFlash(false), 200)
          }
          frames.push(await snap())
          setPhotos([...frames])
        } else {
          setMotionMsg('Đang quay… cử động đi nào!')
          const end = Date.now() + 1600
          while (Date.now() < end) {
            if (stop()) return
            const f = live.current?.snapshot()
            if (f && f !== frames[frames.length - 1]) frames.push(f)
            await sleep(90)
          }
          if (frames.length < 4) throw new Error('Máy ảnh gửi hình chậm quá, chưa quay được. Thử lại nhé.')
        }
      }
      setMotionMsg('Đang tạo ảnh động…')
      const overlay = ev?.motionOverlayPath ? await window.ronbooth.templates.readOverlay(ev.motionOverlayPath) : null
      const rot = settings ? liveTurn(settings.camera) : 0
      const gif = await buildGif({
        frames: rot ? await Promise.all(frames.map((f) => rotateDataUrl(f, rot))) : frames,
        kind: motion,
        overlay: overlay ? await loadImage(overlay) : null,
        filterCss: filterCss(filter)
      })
      if (stop()) return
      setMotionMsg(null)
      setComposite(gif)
      setStep('review')
    } catch (e) {
      setCount(null)
      setFlash(false)
      setMotionMsg(null)
      setShotError(friendlyError(e))
    } finally {
      shooting.current = false
    }
  }, [motion, ev, filter, settings])

  useEffect(() => {
    if (step === 'shoot' && settings && (motion || started)) void (motion ? runMotion() : runShoot())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, settings, runShoot, started])

  // Mỗi lần vào màn chụp (kể cả chụp lại) đều canh dáng trước, hình xem trước cắt theo ô sắp chụp.
  useEffect(() => {
    if (step !== 'shoot') return setStarted(false)
    poseSince.current = Date.now()
    setCurSlot(redo ?? 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const startShoot = (): void => {
    // Khách chạm đúp lúc chọn khung thì lần chạm thứ hai không được tính là bắt đầu chụp.
    if (Date.now() - poseSince.current < 600) return
    setStarted(true)
  }

  // Khách đổi ảnh nền phông xanh ở màn xem lại.
  const pickBg = async (i: number): Promise<void> => {
    if (i === bgIdx || !tpl || recomposing) return
    setBgIdx(i)
    setRecomposing(true)
    try {
      setComposite(await composeFinal(tpl, photos, ev, { filter, beauty: ev?.beauty, tones, chroma: chromaFor(i) }, await printUrl(tpl)))
    } finally {
      setRecomposing(false)
    }
  }

  /** Thay ảnh của một ô (ảnh AI, hoặc trả lại ảnh gốc) rồi ghép lại ảnh in. `tone`: ảnh AI không nhận mức sáng, màu đã chỉnh cho ảnh gốc. */
  const swapPhoto = async (i: number, image: string, tone: Tone): Promise<void> => {
    if (!tpl) return
    const next = photos.map((p, k) => (k === i ? image : p))
    const nextTones = photos.map((_, k) => (k === i ? tone : (tones[k] ?? NO_TONE)))
    setRecomposing(true)
    try {
      setComposite(await composeFinal(tpl, next, ev, { filter, beauty: ev?.beauty, tones: nextTones, chroma: chromaFor(bgIdx) }, await printUrl(tpl)))
      setPhotos(next)
      setTones(nextTones)
    } finally {
      setRecomposing(false)
    }
  }
  const aiAspects = ((): number[] => {
    if (!tpl) return []
    const d = designSize(tpl.paper, tpl.orientation)
    return tpl.slots.map((s) => (s.w * d.width) / (s.h * d.height))
  })()
  const aiLeft = Math.max(0, (ev?.aiTries ?? AI_TRIES) - aiMade)

  // Khách đổi bộ lọc ở màn xem lại: ghép lại ảnh in.
  const pickFilter = async (id: string): Promise<void> => {
    if (id === filter || !tpl || recomposing) return
    setFilter(id)
    if (motion) return
    setRecomposing(true)
    try {
      setComposite(await composeFinal(tpl, photos, ev, { filter: id, beauty: ev?.beauty, tones, chroma: chromaFor(bgIdx) }, await printUrl(tpl)))
    } finally {
      setRecomposing(false)
    }
  }

  // Chỉnh ảnh xong: ghép lại ảnh in ở độ phân giải đầy đủ.
  const applyTones = async (next: Tone[]): Promise<void> => {
    setToning(false)
    if (!tpl || recomposing || (!next.some(isEdited) && !tones.some(isEdited))) return setQuick(null)
    setRecomposing(true)
    try {
      setComposite(await composeFinal(tpl, photos, ev, { filter, beauty: ev?.beauty, tones: next, chroma: chromaFor(bgIdx) }, await printUrl(tpl)))
      setTones(next)
    } finally {
      setQuick(null)
      setRecomposing(false)
    }
  }

  // Mở hộp nhận ảnh khi vào bước gửi ảnh, đóng khi rời bước đó.
  useEffect(() => {
    if (step !== 'upload' || !tpl) return
    let alive = true
    const need = tpl.slots.length
    const got: string[] = []
    setPhotos([])
    setTones([])
    setUploadErr(null)
    setUploadLink(null)
    setQr(null)
    const off = window.ronbooth.upload.onPhoto((dataUrl) => {
      if (!alive || got.length >= need) return
      got.push(dataUrl)
      setPhotos([...got])
      // Có ảnh mới là khách vẫn đang dùng: báo cho bộ đếm "không thao tác" đếm lại từ đầu.
      window.dispatchEvent(new Event('keydown'))
      if (got.length === need) {
        void printUrl(tpl).then((url) => composeFinal(tpl, got, ev, { filter, beauty: ev?.beauty, chroma: chromaFor(bgIdx) }, url)).then((c) => {
          if (!alive) return
          setComposite(c)
          setStep('review')
        })
      }
    })
    const show = async (link: UploadLink): Promise<void> => {
      const code = await QRCode.toDataURL(link.url, { margin: 1, width: 480 })
      if (!alive) return
      setUploadLink(link)
      setQr(code)
    }
    const offChange = window.ronbooth.upload.onChange((link) => {
      if (!alive) return
      if (link) void show(link)
      else window.dispatchEvent(new Event('keydown'))
    })
    void window.ronbooth.upload.start(need).then(async (link) => {
      if (!alive) return
      if (!link) return setUploadErr('Chưa bật chia sẻ QR hoặc máy chưa vào mạng Wi‑Fi. Vào Admin, mục Chia sẻ để bật.')
      await show(link)
      const info = await window.ronbooth.share.info()
      if (alive) setShare(info)
    })
    return () => {
      alive = false
      off()
      offChange()
      void window.ronbooth.upload.stop()
    }
  }, [step, tpl, ev])

  /** Tạo GIF từ các ảnh của khung ở nền. Khách về màn chờ sớm thì vẫn làm tiếp để ảnh có trong album và mã QR. */
  const makeFrameGif = async (rec: SessionRecord, t: Template): Promise<void> => {
    setFrameGif('wait')
    try {
      const gif = await buildFrameGif(t, photos, ev, { filter, beauty: ev?.beauty, tones, chroma: chromaFor(bgIdx) })
      const saved = await window.ronbooth.session.addGif(rec.eventId, rec.id, gif)
      if (aborted.current || !saved) return
      setFrameGif(gif)
      if (settings?.share.qrSource !== 'drive') return
      const q = await gifQr(rec.id, 480)
      if (!aborted.current) setFrameGifQr(q)
    } catch (e) {
      // Thiếu GIF thì ảnh in vẫn đủ, không làm phiền khách.
      console.warn('[gif] không tạo được GIF từ khung:', e)
      if (!aborted.current) setFrameGif(null)
    }
  }

  const finish = async (print: boolean): Promise<void> => {
    if ((!tpl && !motion) || !ev || !composite || busy) return
    setBusy(true)
    const withGif = !motion && !phone && wantsFrameGif(ev, photos)
    try {
      const rec = await window.ronbooth.session.save({
        eventId: ev.id,
        templateId: tpl?.id ?? '',
        composite,
        // Ảnh gốc của các ô đã hoá trang nằm sau cùng.
        photos: motion ? [] : [...photos, ...Object.values(originals).map((o) => o.image)],
        source: phone ? 'phone' : 'booth',
        kind: motion ?? 'photo',
        gifPending: withGif,
        webId: tpl ? (await reserveWeb(tpl))?.webId : undefined
      })
      setRecord(rec)
      setShare(await window.ronbooth.share.info())
      setQr(null)
      // Link Google Drive có thể mất vài chục giây: tạo mã ở nền, khách vẫn thấy màn cảm ơn ngay.
      void sessionQr(rec.id, 480, (t) => !aborted.current && setQrNote(t)).then((r) => {
        if (aborted.current) return
        setQr(r.qr)
        setOnline(r.online)
      })
      if (print) {
        setPrintMsg('Đang in ảnh…')
        // Gửi lệnh in trước, rồi mới tạo GIF song song.
        const printing = window.ronbooth.printer.print({ sessionId: rec.id, eventId: ev.id, copies })
        if (withGif && tpl) void makeFrameGif(rec, tpl)
        const r = await printing
        setPrintMsg(r.ok ? (r.note ?? 'Ảnh đang được in, vui lòng chờ ở khay máy in') : `Không in được: ${r.error}`)
      } else {
        setPrintMsg(null)
        if (withGif && tpl) void makeFrameGif(rec, tpl)
      }
      setStep('done')
    } finally {
      setBusy(false)
    }
  }

  if (!settings) return <div className="screen center">Đang tải…</div>

  const slotAspect = (() => {
    if (frameOverlay) return frameOverlay.rect.w / frameOverlay.rect.h
    if (ev?.shootCrop === false || motion || !tpl) return undefined
    const sl = tpl.slots[curSlot] ?? tpl.slots[0]
    if (!sl) return undefined
    const d = designSize(tpl.paper, tpl.orientation)
    return (sl.w * d.width) / (sl.h * d.height)
  })()

  return (
    <div className="screen booth" style={accentVars(ev?.accentColor) as React.CSSProperties}>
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

      {step === 'shoot' && (tpl || motion) && (
        <section className="step shoot">
          <LiveView
            ref={live}
            settings={settings}
            className="big"
            filter={filterCss(filter)}
            hidden={ev?.shootLiveView === false && !posing}
            aspect={slotAspect}
            chroma={liveChroma}
            frameOverlay={frameOverlay}
          />
          {posing && (
            <button className="pose" onClick={startShoot}>
              <span>Canh dáng xong, chạm màn hình để chụp</span>
            </button>
          )}
          {justShot && (
            <div className="just-shot">
              <img src={justShot} alt="" style={{ filter: filterCss(filter) }} />
            </div>
          )}
          {count !== null && <div className={`countdown ${frameOverlay && ev?.shootLiveView !== false ? 'aside' : ''}`}>{count}</div>}
          {cheese && ev?.cheeseText !== '' && !shotError && (
            <div className="cheese">{cheeseImg ? <img src={cheeseImg} alt="" /> : <span>{ev?.cheeseText ?? 'Cười lên nào!'}</span>}</div>
          )}
          {motionMsg && (
            <div className="cheese">
              <span className="small">{motionMsg}</span>
            </div>
          )}
          {flash && <div className="flash" />}
          {motion && <div className="mode-tag">{motion === 'gif' ? 'Ảnh GIF' : 'Boomerang'}</div>}
          {ev?.shootCancel !== false && !shotError && (
            <button
              className="shoot-cancel"
              onClick={() => {
                aborted.current = true
                home()
              }}
            >
              ✕ Huỷ
            </button>
          )}
          {ev?.shootThumbs !== false && (tpl || motion === 'gif') && (
            <div className={`shot-strip pos-${ev?.thumbPosition ?? 'bottom'}`}>
              {(motion === 'gif' ? [0, 1, 2, 3] : tpl!.slots.map((_, i) => i)).map((i) => (
                <div key={i} className={`shot ${photos[i] ? 'has' : ''} ${redo === i ? 'redo' : ''}`}>
                  {photos[i] ? (
                    <img
                      src={photos[i]}
                      alt=""
                      style={{ filter: filterCss(filter), transform: motion && liveTurn(settings.camera) ? `rotate(${liveTurn(settings.camera)}deg)` : undefined }}
                    />
                  ) : (
                    i + 1
                  )}
                </div>
              ))}
            </div>
          )}
          {shotError && (
            <div className="shot-error">
              <p>{shotError}</p>
              <button onClick={() => void (motion ? runMotion() : runShoot())}>Thử lại</button>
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
                {uploadLink && !uploadLink.web && share?.wifiName && (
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
                {uploadLink && !uploadLink.web && <p className="url">{uploadLink.url}</p>}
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

      {step === 'review' && (tpl || motion) && composite && (
        <section className="step review">
          <img className={`preview ${recomposing ? 'dim' : ''}`} src={quick ?? composite} alt="" ref={shownRef} style={quick ? { width: shownW.current } : undefined} />
          {toning && tpl && (
            <div className="actions">
              <ToneEditor
                template={tpl}
                photos={photos}
                event={ev}
                look={{ filter, beauty: ev?.beauty, chroma: chromaFor(bgIdx) }}
                tones={tones}
                color={ev?.toneAdjust !== false}
                beauty={ev?.makeupAdjust !== false}
                qr={() => printUrl(tpl)}
                onPreview={setQuick}
                onDone={(t) => void applyTones(t)}
                onCancel={() => {
                  setToning(false)
                  setQuick(null)
                }}
              />
            </div>
          )}
          {!toning && (
            <div className="actions">
              <h2>{motion ? 'Ảnh động của bạn đây!' : 'Ảnh của bạn đây!'}</h2>
              {!motion && ev?.filterMode === 'guest' && photos[0] && (
                <div className="filter-pick">
                  {FILTERS.map((f) => (
                    <button key={f.id} className={f.id === filter ? 'on' : ''} disabled={busy} onClick={() => void pickFilter(f.id)}>
                      <img src={photos[0]} alt="" style={{ filter: f.css }} />
                      <span>{f.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {chromaOn && gs?.pick === 'guest' && bgs.length > 1 && (
                <div className="filter-pick bg-pick">
                  {bgs.map((b, i) => (
                    <button key={i} className={i === bgIdx ? 'on' : ''} disabled={busy} onClick={() => void pickBg(i)}>
                      <img src={b.src} alt="" />
                      <span>Nền {i + 1}</span>
                    </button>
                  ))}
                </div>
              )}
              {ai?.ready && aiLeft > 0 && !chromaOn && (
                <button className="ai-open" disabled={busy || recomposing} onClick={() => setAiOpen(true)}>
                  Hoá trang bằng AI
                </button>
              )}
              {Object.keys(originals).length > 0 && (
                <button
                  className="ghost"
                  disabled={busy || recomposing}
                  onClick={() => {
                    const [i, o] = Object.entries(originals)[0]
                    void swapPhoto(Number(i), o.image, o.tone).then(() => setOriginals(({ [Number(i)]: _, ...rest }) => rest))
                  }}
                >
                  Bỏ ảnh AI, dùng lại ảnh gốc
                </button>
              )}
              {!motion && (ev?.toneAdjust !== false || ev?.makeupAdjust !== false) && (
                <button
                  disabled={busy || recomposing}
                  onClick={() => {
                    shownW.current = shownRef.current?.offsetWidth
                    setToning(true)
                  }}
                >
                  {ev?.makeupAdjust === false ? 'Chỉnh sáng và màu' : ev?.toneAdjust === false ? 'Mịn da, trang điểm' : 'Chỉnh màu, trang điểm'}
                </button>
              )}
              {!phone && !motion && photos.length > 1 && (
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
              {settings.printer.enabled && !motion && (
                <div className="copies">
                  <span>Số bản in</span>
                  <button onClick={() => setCopies((c) => Math.max(1, c - 1))}>−</button>
                  <b>{copies}</b>
                  <button onClick={() => setCopies((c) => Math.min(10, c + 1))}>+</button>
                </div>
              )}
              {settings.printer.enabled && !motion && (
                <button className="primary" disabled={busy || recomposing} onClick={() => void finish(true)}>
                  In ảnh
                </button>
              )}
              <button className={motion ? 'primary' : ''} disabled={busy || recomposing} onClick={() => void finish(false)}>
                {motion ? 'Lấy ảnh về điện thoại' : settings.printer.enabled ? 'Không in, chỉ lấy ảnh' : 'Xong'}
              </button>
              <button
                className="ghost"
                disabled={busy}
                onClick={() => {
                  setRedo(null)
                  setPhotos([])
                  setComposite(null)
                  setStep(phone ? 'upload' : 'shoot')
                }}
              >
                {motion ? 'Chụp lại' : phone ? 'Gửi ảnh khác' : photos.length > 1 ? 'Chụp lại tất cả' : 'Chụp lại'}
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
          )}
        </section>
      )}

      {step === 'review' && aiOpen && ai && (
        <AiDress
          characters={ai.characters}
          freeText={!!ev?.aiFreeText}
          label={!!ev?.aiLabel}
          photos={photos.map((p, i) => originals[i]?.image ?? p)}
          current={photos}
          aspects={aiAspects}
          left={aiLeft}
          agreed={aiAgreed}
          onAgree={() => setAiAgreed(true)}
          onMade={() => setAiMade((n) => n + 1)}
          onUse={(i, image) => {
            setAiOpen(false)
            setOriginals((o) => ({ ...o, [i]: o[i] ?? { image: photos[i], tone: tones[i] ?? NO_TONE } }))
            void swapPhoto(i, image, NO_TONE)
          }}
          onClose={() => setAiOpen(false)}
        />
      )}

      {step === 'done' && (
        <section className="step done">
          {composite && (
            <div className={frameGif ? 'pics' : undefined}>
              <img className="preview small" src={composite} alt="" />
              {frameGif && (
                <div className="gif-side">
                  {frameGif === 'wait' ? <p className="hint">Đang tạo ảnh GIF…</p> : <img src={frameGif} alt="Ảnh GIF" />}
                  {frameGifQr && (
                    <>
                      <img className="qr" src={frameGifQr} alt="QR ảnh GIF" />
                      <p>Quét mã này để tải ảnh GIF</p>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="actions">
            <h2>Cảm ơn bạn!</h2>
            {printMsg && <p>{printMsg}</p>}
            {qrNote && <p className="hint">{qrNote}</p>}
            {qr ? (
              <>
                <img className="qr" src={qr} alt="QR" />
                <p>Quét mã để tải ảnh về điện thoại</p>
                {!online && share?.wifiName && (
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
              record && !qrNote && <p>Ảnh đã được lưu.</p>
            )}
            <ShareButtons rec={record} ev={ev} qr={qr} share={share} online={online} />
            <button className="primary" onClick={home}>
              Xong
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
