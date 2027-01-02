import { useEffect, useState } from 'react'
import { FILTERS } from '@shared/filters'
import { altLabel, appliedSetup, DEFAULT_SETUP, MEDIA_LABEL, presetNote, QUALITY_LABEL, type PresetAlt, type PrintMedia, type PrintQuality, type PrintSetup } from '@shared/print-preset'
import { paperInches, paperLabel, paperOf } from '@shared/layout'
import type { PrintAdjust } from '@shared/print-adjust'
import { ReportTab } from '../components/Report'
import { CameraControls } from '../components/CameraControls'
import { PrintAdjustBox } from '../components/PrintAdjust'
import { PrinterDrivers } from '../components/PrinterDrivers'
import { UpdateBadge, UpdateSection } from '../components/Update'
import { LicenseTab } from '../components/License'
import { WelcomeImageEditor } from '../components/WelcomeImage'
import { GreenScreenEditor } from '../components/GreenScreenEditor'
import { NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import QRCode from 'qrcode'
import LiveView from '../components/LiveView'
import { AI_TRIES, aiCharactersFor, type AiCharacter, type AlbumStatus, type BoothEvent, type CameraStatus, type PaperKind, type PrinterChoice, type SessionRecord, type Settings, type ShareInfo, type Template, type Turn, type WebAlbumStatus, type WebLink } from '@shared/types'
import TemplateEditor from '../components/TemplateEditor'
import { listVideoInputs } from '../lib/webcam'
import { testPage } from '../lib/test-page'
import { RemoteSection } from '../components/Remote'
import { ManagerTab } from '../components/Manager'

const isWin = navigator.userAgent.includes('Windows')

export default function Admin(): React.JSX.Element {
  const nav = useNavigate()
  const [version, setVersion] = useState('')
  const [manager, setManager] = useState(false)
  useEffect(() => {
    void window.ronbooth.app.version().then(setVersion)
    const { license } = window.ronbooth
    void license.status().then((s) => setManager(s.manager === true))
    // Hỏi lại máy chủ để thấy ngay khi máy này vừa được đặt làm máy chính hoặc vừa bị bỏ quyền.
    void license.refresh().then((s) => setManager(s.manager === true))
  }, [])
  return (
    <div className="admin">
      <aside>
        <div className="brand">
          RonBooth {version && <span className="brand-version">v{version}</span>}
        </div>
        <button className="to-print" onClick={() => nav('/print')}>
          In ảnh từ app điện thoại
        </button>
        <NavLink to="/admin" end>
          Sự kiện
        </NavLink>
        <NavLink to="/admin/templates">Khung ảnh</NavLink>
        <NavLink to="/admin/camera">Máy ảnh</NavLink>
        <NavLink to="/admin/printer">Máy in</NavLink>
        <NavLink to="/admin/share">Chia sẻ QR</NavLink>
        <NavLink to="/admin/gallery">Ảnh đã chụp</NavLink>
        <NavLink to="/admin/report">Báo cáo</NavLink>
        <NavLink to="/admin/album">Album Drive / NAS</NavLink>
        <NavLink to="/admin/license">Bản quyền</NavLink>
        <NavLink to="/admin/system">Hệ thống</NavLink>
        {manager && <NavLink to="/admin/manager">Quản lý</NavLink>}
        <div className="spacer" />
        <button className="primary" onClick={() => nav('/')}>
          Vào chế độ chụp
        </button>
        <UpdateBadge onOpen={() => nav('/admin/system')} />
      </aside>
      <main>
        <Routes>
          <Route index element={<EventsTab />} />
          <Route path="templates" element={<TemplatesTab />} />
          <Route path="camera" element={<CameraTab />} />
          <Route path="printer" element={<PrinterTab />} />
          <Route path="share" element={<ShareTab />} />
          <Route path="gallery" element={<GalleryTab />} />
          <Route path="report" element={<ReportTab />} />
          <Route path="album" element={<AlbumTab />} />
          <Route path="license" element={<LicenseTab />} />
          <Route path="system" element={<SystemTab />} />
          {manager && <Route path="manager" element={<ManagerTab />} />}
        </Routes>
      </main>
    </div>
  )
}

function useSettings(): [Settings | null, (p: Partial<Settings>) => Promise<void>, () => Promise<void>] {
  const [s, setS] = useState<Settings | null>(null)
  useEffect(() => {
    const load = (): void => void window.ronbooth.settings.get().then(setS)
    load()
    return window.ronbooth.settings.onChanged(load)
  }, [])
  const save = async (p: Partial<Settings>): Promise<void> => setS(await window.ronbooth.settings.set(p))
  const reload = async (): Promise<void> => setS(await window.ronbooth.settings.get())
  return [s, save, reload]
}

// ---------------- Album ----------------
function AlbumTab(): React.JSX.Element {
  const [s, save] = useSettings()
  const [st, setSt] = useState<AlbumStatus | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void window.ronbooth.album.status().then(setSt)
  }, [])
  if (!s) return <div />
  const folders = s.album.folders
  const setFolders = async (f: string[]): Promise<void> => {
    await save({ album: { ...s.album, folders: f } })
    setSt(await window.ronbooth.album.status())
  }
  return (
    <div className="panel">
      <h2>Album trên Google Drive / NAS</h2>
      <p className="hint">
        Sau mỗi lượt chụp, RonBooth tự chép ảnh in và ảnh lẻ vào các thư mục dưới đây, mỗi sự kiện một thư mục con. Chọn thư mục do app đồng bộ
        quản lý thì ảnh tự lên mạng: <b>Google Drive cho máy tính</b> ({isWin ? 'ổ Google Drive trong File Explorer, thường là G:' : 'thư mục trong "Google Drive" ở Finder'}), <b>Synology Drive Client</b>{' '}
        hoặc QNAP Qsync, hoặc ổ NAS đã kết nối trong Finder. Mất mạng ở sự kiện thì ảnh vẫn nằm trên máy, có mạng lại là tự đẩy lên. App cũng tự chép bù
        ảnh còn thiếu khi mở và mỗi 5 phút.
      </p>
      <p className="hint">
        Mỗi khi tạo hoặc sửa sự kiện, app tự tạo thư mục của sự kiện. Với thư mục Google Drive, app tự lấy link thư mục làm mã QR album cho khách.
        Chỉ cần làm một lần: trên drive.google.com, chia sẻ thư mục cha (vd. &quot;RonBooth&quot;) ở chế độ <b>Bất kỳ ai có đường liên kết đều xem được</b>,
        mọi thư mục sự kiện bên trong sẽ tự mở được cho khách.
      </p>
      <label className="check">
        <input type="checkbox" checked={s.album.originals} onChange={(e) => void save({ album: { ...s.album, originals: e.target.checked } })} />
        Chép cả ảnh gốc từng tấm (tắt thì album chỉ có ảnh in đã ghép khung, nhẹ và lên mạng nhanh hơn)
      </label>
      {folders.length === 0 && <p>Chưa chọn thư mục nào.</p>}
      {folders.map((f, i) => (
        <div key={f} className="row">
          <code style={{ flex: 1, wordBreak: 'break-all' }}>{f}</code>
          <button className="ghost" onClick={() => void setFolders(folders.filter((_, j) => j !== i))}>
            Bỏ
          </button>
        </div>
      ))}
      <div className="row">
        <button
          onClick={async () => {
            const p = await window.ronbooth.album.pickFolder()
            if (p && !folders.includes(p)) await setFolders([...folders, p])
          }}
        >
          + Thêm thư mục
        </button>
        <button
          className="primary"
          disabled={busy || folders.length === 0}
          onClick={async () => {
            setBusy(true)
            try {
              setSt(await window.ronbooth.album.syncNow())
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Đang chép…' : 'Chép ngay ảnh còn thiếu'}
        </button>
      </div>
      {st?.lastRun && (
        <p className={st.errors.length ? 'err' : 'ok'}>
          Lần chép gần nhất lúc {new Date(st.lastRun).toLocaleTimeString('vi-VN')}, đã chép {st.copied} file từ khi mở app.
          {st.errors.map((e) => (
            <span key={e}>
              <br />
              {e}
            </span>
          ))}
        </p>
      )}
    </div>
  )
}

// ---------------- Sự kiện ----------------
function EventsTab(): React.JSX.Element {
  const [events, setEvents] = useState<BoothEvent[]>([])
  const [templates, setTemplates] = useState<Template[]>([])
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [edit, setEdit] = useState<BoothEvent | null>(null)
  const [gsSettings] = useSettings()
  /** Vì sao máy này chưa dùng được hoá trang AI, để người đặt sự kiện khỏi thắc mắc khi không thấy nút. */
  const [aiError, setAiError] = useState<string | null>(null)
  const [aiAll, setAiAll] = useState<AiCharacter[]>([])
  const aiOn = !!edit?.aiMode
  useEffect(() => {
    if (!aiOn) return setAiError(null)
    let live = true
    void window.ronbooth.ai.status().then((r) => {
      if (!live) return
      setAiError(r.ready ? null : (r.error ?? 'Chưa dùng được chụp AI.'))
      setAiAll(r.characters)
    })
    return () => void (live = false)
  }, [aiOn])

  const load = async (): Promise<void> => {
    const [e, t, s] = await Promise.all([
      window.ronbooth.events.list(),
      window.ronbooth.templates.list(),
      window.ronbooth.settings.get()
    ])
    setEvents(e)
    setTemplates(t)
    setCurrentId(s.currentEventId)
  }
  useEffect(() => {
    void load()
    return window.ronbooth.settings.onChanged(() => void load())
  }, [])

  const blank = (): BoothEvent => ({
    id: `ev-${crypto.randomUUID().slice(0, 8)}`,
    name: 'Sự kiện mới',
    welcomeText: 'Chạm để chụp ảnh',
    date: new Date().toISOString().slice(0, 10),
    templateIds: templates.map((t) => t.id),
    countdownSec: 3,
    copies: 1,
    printLimit: 0,
    printCount: 0,
    accentColor: '#e8505b',
    createdAt: Date.now()
  })

  if (edit) {
    const set = <K extends keyof BoothEvent>(k: K, v: BoothEvent[K]): void => setEdit({ ...edit, [k]: v })
    return (
      <div className="panel">
        <h2>{events.some((e) => e.id === edit.id) ? 'Sửa sự kiện' : 'Sự kiện mới'}</h2>
        <label>
          Tên sự kiện
          <input value={edit.name} onChange={(e) => set('name', e.target.value)} />
        </label>
        <label>
          Lời chào trên màn hình
          <input value={edit.welcomeText} onChange={(e) => set('welcomeText', e.target.value)} />
        </label>
        <div className="row">
          <label>
            Ngày
            <input type="date" value={edit.date} onChange={(e) => set('date', e.target.value)} />
          </label>
          <label>
            Màu chủ đạo
            <input type="color" value={edit.accentColor} onChange={(e) => set('accentColor', e.target.value)} />
          </label>
        </div>
        <div className="row">
          <label>
            Đếm ngược (giây)
            <input type="number" min={1} max={10} value={edit.countdownSec} onChange={(e) => set('countdownSec', Number(e.target.value))} />
          </label>
          <label>
            Xem lại mỗi ảnh (giây, 0 = tắt)
            <input
              type="number"
              min={0}
              max={10}
              step={0.5}
              value={edit.reviewSec ?? 2}
              onChange={(e) => set('reviewSec', Number(e.target.value))}
            />
          </label>
          <label>
            Số bản in mặc định
            <input type="number" min={1} max={10} value={edit.copies} onChange={(e) => set('copies', Number(e.target.value))} />
          </label>
          <label>
            Giới hạn tờ in (0 = không giới hạn)
            <input type="number" min={0} value={edit.printLimit} onChange={(e) => set('printLimit', Number(e.target.value))} />
          </label>
        </div>
        <WelcomeImageEditor value={edit} onChange={(p) => setEdit((e) => e && { ...e, ...p })} />
        <label className="check">
          <input type="checkbox" checked={!!edit.phoneUpload} onChange={(e) => set('phoneUpload', e.target.checked)} />
          Cho khách in ảnh từ điện thoại (nút &quot;In ảnh từ điện thoại&quot; trên màn chào, khách quét mã QR để gửi ảnh; cần bật chia sẻ QR)
        </label>
        <label>
          Link album cả sự kiện cho khách (không dùng khi mã QR đang mở trang web tải ảnh). Để trống: nếu đã chọn thư mục Google Drive ở tab Album, app tự tạo thư mục sự kiện và tự điền link
          sau khi lưu (vài giây). Có thể dán link khác (Synology Photos…)
          <input
            placeholder="https://drive.google.com/drive/folders/…"
            value={edit.albumUrl ?? ''}
            onChange={(e) => setEdit({ ...edit, albumUrl: e.target.value.trim() || undefined, albumAuto: false })}
          />
        </label>
        {events.some((e) => e.id === edit.id) && <EventWebAlbum eventId={edit.id} />}
        <label className="check">
          <input type="checkbox" checked={edit.albumQr !== false} onChange={(e) => set('albumQr', e.target.checked)} />
          Cho khách thấy mã QR album cả sự kiện (ai quét được đều xem được ảnh của mọi khách; tắt thì bạn tự gửi link)
        </label>
        <label className="check">
          <input type="checkbox" checked={edit.guestGallery !== false} onChange={(e) => set('guestGallery', e.target.checked)} />
          Cho khách xem lại ảnh đã chụp của sự kiện (nút &quot;Xem ảnh đã chụp&quot; trên màn chào, lấy lại mã QR hoặc in lại)
        </label>
        <fieldset>
          <legend>Màn hình chụp</legend>
          <label className="check">
            <input type="checkbox" checked={edit.shootLiveView !== false} onChange={(e) => set('shootLiveView', e.target.checked)} />
            Hiện hình máy ảnh lúc đếm ngược (tắt thì khách chỉ thấy số đếm)
          </label>
          <label className="check">
            <input type="checkbox" checked={edit.shootCrop !== false} onChange={(e) => set('shootCrop', e.target.checked)} />
            Cắt hình xem trước đúng tỉ lệ ô ảnh của khung (khách thấy đúng phần sẽ in)
          </label>
          <label className="check">
            <input type="checkbox" checked={edit.shootFrame !== false} onChange={(e) => set('shootFrame', e.target.checked)} />
            Hiện khung lên hình lúc chụp để canh góc (khung có ảnh PNG; hình tự cắt theo ô ảnh)
          </label>
          <label className="check">
            <input type="checkbox" checked={edit.shootFlash !== false} onChange={(e) => set('shootFlash', e.target.checked)} />
            Chớp trắng màn hình khi chụp
          </label>
          <label className="check">
            <input type="checkbox" checked={edit.shootThumbs !== false} onChange={(e) => set('shootThumbs', e.target.checked)} />
            Hiện ảnh nhỏ các tấm đã chụp
          </label>
          {edit.shootThumbs !== false && (
            <label>
              Vị trí ảnh nhỏ
              <select value={edit.thumbPosition ?? 'bottom'} onChange={(e) => set('thumbPosition', e.target.value as BoothEvent['thumbPosition'])}>
                <option value="bottom">Dưới</option>
                <option value="top">Trên</option>
                <option value="left">Trái</option>
                <option value="right">Phải</option>
              </select>
            </label>
          )}
          <label className="check">
            <input type="checkbox" checked={edit.shootCancel !== false} onChange={(e) => set('shootCancel', e.target.checked)} />
            Nút &quot;Huỷ&quot; để khách thoát giữa chừng
          </label>
          <label>
            Chữ hiện lúc máy đang chụp (để trống để tắt)
            <input
              value={edit.cheeseText ?? 'Cười lên nào!'}
              onChange={(e) => set('cheeseText', e.target.value)}
              disabled={!!edit.cheeseImagePath}
            />
          </label>
          <div className="row">
            <button
              onClick={async () => {
                const f = await window.ronbooth.templates.pickOverlay()
                if (f) set('cheeseImagePath', f)
              }}
            >
              {edit.cheeseImagePath ? 'Đổi ảnh "Say cheese"' : 'Dùng ảnh PNG thay cho chữ'}
            </button>
            {edit.cheeseImagePath && (
              <>
                <span className="hint">{edit.cheeseImagePath.split(/[\\/]/).pop()}</span>
                <button className="ghost" onClick={() => set('cheeseImagePath', undefined)}>
                  Bỏ ảnh
                </button>
              </>
            )}
          </div>
        </fieldset>
        <fieldset>
          <legend>Chỉnh màu và làm mịn da</legend>
          <label className="check">
            <input type="checkbox" checked={edit.toneAdjust !== false} onChange={(e) => set('toneAdjust', e.target.checked)} />
            Cho chỉnh sáng và màu ở màn xem lại (cứu ảnh bị tối hoặc sai màu, không đổi màu khung)
          </label>
          <label className="check">
            <input type="checkbox" checked={edit.makeupAdjust !== false} onChange={(e) => set('makeupAdjust', e.target.checked)} />
            Cho chỉnh mịn da và trang điểm ở màn xem lại (son môi, má hồng, xử lý ngay trên máy này)
          </label>
          <label>
            Bộ lọc
            <select value={edit.filterMode ?? 'off'} onChange={(e) => set('filterMode', e.target.value as BoothEvent['filterMode'])}>
              <option value="off">Tắt</option>
              <option value="fixed">Dùng một bộ lọc cho cả sự kiện</option>
              <option value="guest">Cho khách tự chọn ở màn xem lại</option>
            </select>
          </label>
          {edit.filterMode && edit.filterMode !== 'off' && (
            <>
              <p className="hint">{edit.filterMode === 'fixed' ? 'Bộ lọc dùng cho mọi ảnh:' : 'Bộ lọc chọn sẵn (khách đổi được):'}</p>
              <div className="filter-admin">
                {FILTERS.map((f) => (
                  <button key={f.id} className={(edit.filter ?? 'none') === f.id ? 'on' : ''} onClick={() => set('filter', f.id)}>
                    {f.label}
                  </button>
                ))}
              </div>
            </>
          )}
          <label>
            Làm mịn da: {edit.beauty ? `mức ${edit.beauty}` : 'tắt'}
            <input type="range" min={0} max={10} value={edit.beauty ?? 0} onChange={(e) => set('beauty', Number(e.target.value))} />
          </label>
          <p className="hint">Áp lên ảnh in và ảnh động. Ảnh gốc từng tấm vẫn giữ nguyên, không lọc, không chỉnh.</p>
        </fieldset>
        <fieldset>
          <legend>Gửi ảnh cho khách</legend>
          <label className="check">
            <input type="checkbox" checked={edit.airdrop !== false} onChange={(e) => set('airdrop', e.target.checked)} />
            Nút &quot;AirDrop sang iPhone&quot; ở màn cảm ơn (chỉ máy Mac)
          </label>
          <label className="check">
            <input type="checkbox" checked={edit.zalo !== false} onChange={(e) => set('zalo', e.target.checked)} />
            Nút &quot;Gửi qua Zalo&quot; ở màn cảm ơn (hướng dẫn khách quét QR bằng Zalo)
          </label>
          <p className="hint">
            Trang tải ảnh khi khách quét QR luôn có nút &quot;Gửi qua Zalo / chia sẻ&quot;. Khách chụp ảnh xong quét QR, bấm nút đó để gửi ảnh vào Zalo.
          </p>
        </fieldset>
        <fieldset>
          <legend>Hoá trang AI</legend>
          <label className="check">
            <input type="checkbox" checked={!!edit.aiMode} onChange={(e) => set('aiMode', e.target.checked)} />
            Cho khách hoá trang thành nhân vật ở màn xem lại
          </label>
          {edit.aiMode && (
            <>
              <label className="check">
                <input type="checkbox" checked={!!edit.aiFreeText} onChange={(e) => set('aiFreeText', e.target.checked)} />
                Cho khách tự mô tả nhân vật (gõ tại booth hoặc quét mã bằng điện thoại)
              </label>
              <label className="check">
                <input type="checkbox" checked={!!edit.aiLabel} onChange={(e) => set('aiLabel', e.target.checked)} />
                In dòng &quot;Ảnh tạo bằng AI&quot; ở góc ảnh
              </label>
              {aiAll.length > 0 && (
                <>
                  <p>Nhân vật cho khách chọn ở sự kiện này:</p>
                  <div className="ai-choose">
                    {aiAll.map((c) => {
                      const on = aiCharactersFor(aiAll, edit.aiPick).map((x) => x.id)
                      return (
                        <label className="check" key={c.id}>
                          <input type="checkbox" checked={on.includes(c.id)} onChange={(e) => set('aiPick', e.target.checked ? [...on, c.id] : on.filter((x) => x !== c.id))} />
                          {c.image ? <img src={c.image} alt="" /> : <div className="ai-blank">?</div>}
                          <span>{c.label}</span>
                        </label>
                      )
                    })}
                  </div>
                  {aiCharactersFor(aiAll, edit.aiPick).length === 0 && !edit.aiFreeText && <p className="err">Chưa chọn nhân vật nào nên nút hoá trang sẽ không hiện.</p>}
                  <p className="hint">Muốn thêm nhân vật khách đặt riêng: mở trang quản lý bằng trình duyệt, mục Khách, phần Nhân vật đặt riêng.</p>
                </>
              )}
              <label>
                Số ảnh AI tối đa mỗi lượt chụp
                <input type="number" min={1} max={5} value={edit.aiTries ?? AI_TRIES} onChange={(e) => set('aiTries', Math.min(5, Math.max(1, Math.round(Number(e.target.value)) || 1)))} />
              </label>
              {aiError && <p className="err">{aiError} Nút hoá trang chưa hiện trên máy này.</p>}
              {edit.greenScreen?.enabled && <p className="err">Đang bật phông xanh: hoá trang AI không chạy cùng phông xanh, nút sẽ không hiện.</p>}
            </>
          )}
          <p className="hint">
            Cần internet. Mỗi ảnh AI đều tính tiền. Ảnh được gửi tới dịch vụ AI của Google ở nước ngoài nên khách phải bấm đồng ý trước. Chỉ dành cho ảnh có toàn người từ 18 tuổi: tiệc có nhiều trẻ em thì nên tắt.
          </p>
        </fieldset>
        <GreenScreenEditor value={edit.greenScreen} onChange={(g) => set('greenScreen', g)} settings={gsSettings} />
        <fieldset>
          <legend>Ảnh động</legend>
          <label className="check">
            <input type="checkbox" checked={edit.frameGif !== false} onChange={(e) => set('frameGif', e.target.checked)} />
            Khung có từ 2 ảnh: tạo thêm ảnh GIF từ các ảnh vừa chụp, khách tải cùng ảnh in
          </label>
          <label className="check">
            <input type="checkbox" checked={!!edit.gifMode} onChange={(e) => set('gifMode', e.target.checked)} />
            Nút &quot;Ảnh GIF&quot; trên màn chào (chụp 4 tấm nối thành ảnh động)
          </label>
          <label className="check">
            <input type="checkbox" checked={!!edit.boomerangMode} onChange={(e) => set('boomerangMode', e.target.checked)} />
            Nút &quot;Boomerang&quot; trên màn chào (quay 1,6 giây, chạy tới rồi lui)
          </label>
          <p className="hint">Ảnh động không in, khách quét mã QR để tải về. Cần bật chia sẻ QR.</p>
          <div className="row">
            <button
              onClick={async () => {
                const f = await window.ronbooth.templates.pickOverlay()
                if (f) set('motionOverlayPath', f)
              }}
            >
              {edit.motionOverlayPath ? 'Đổi ảnh phủ' : 'Thêm ảnh phủ PNG (logo, tên sự kiện)'}
            </button>
            {edit.motionOverlayPath && (
              <>
                <span className="hint">{edit.motionOverlayPath.split(/[\\/]/).pop()}</span>
                <button className="ghost" onClick={() => set('motionOverlayPath', undefined)}>
                  Bỏ ảnh phủ
                </button>
              </>
            )}
          </div>
          <p className="hint">Ảnh phủ quyết định tỉ lệ ảnh động, ví dụ PNG 1080x1350 cho ảnh dọc. Không có ảnh phủ thì theo tỉ lệ máy ảnh.</p>
        </fieldset>
        <fieldset>
          <legend>Khung dùng trong sự kiện</legend>
          {templates.map((t) => (
            <label key={t.id} className="check">
              <input
                type="checkbox"
                checked={edit.templateIds.includes(t.id)}
                onChange={(e) =>
                  set('templateIds', e.target.checked ? [...edit.templateIds, t.id] : edit.templateIds.filter((x) => x !== t.id))
                }
              />
              {t.name}
            </label>
          ))}
        </fieldset>
        <div className="row">
          <button
            className="primary"
            onClick={async () => {
              await window.ronbooth.events.save(edit)
              setEdit(null)
              await load()
            }}
          >
            Lưu
          </button>
          <button className="ghost" onClick={() => setEdit(null)}>
            Huỷ
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="panel">
      <div className="row between">
        <h2>Sự kiện</h2>
        <button className="primary" onClick={() => setEdit(blank())}>
          + Tạo sự kiện
        </button>
      </div>
      <table>
        <thead>
          <tr>
            <th>Tên</th>
            <th>Ngày</th>
            <th>Đã in</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {events.map((e) => (
            <tr key={e.id} className={e.id === currentId ? 'current' : ''}>
              <td>
                {e.name} {e.id === currentId && <span className="tag">Đang chạy</span>}
              </td>
              <td>{e.date}</td>
              <td>
                {e.printCount}
                {e.printLimit > 0 ? ` / ${e.printLimit}` : ''}
              </td>
              <td className="actions-cell">
                {e.id !== currentId && (
                  <button
                    onClick={async () => {
                      await window.ronbooth.events.setCurrent(e.id)
                      await load()
                    }}
                  >
                    Chạy sự kiện này
                  </button>
                )}
                <button onClick={() => setEdit(e)}>Sửa</button>
                <button
                  onClick={async () => {
                    await window.ronbooth.events.save({ ...e, id: `ev-${crypto.randomUUID().slice(0, 8)}`, name: `${e.name} (bản sao)`, printCount: 0, createdAt: Date.now() })
                    await load()
                  }}
                >
                  Nhân bản
                </button>
                <button
                  onClick={async () => {
                    await window.ronbooth.events.resetPrintCount(e.id)
                    await load()
                  }}
                >
                  Đặt lại số in
                </button>
                <button
                  className="danger"
                  onClick={async () => {
                    if (!window.confirm(`Xoá sự kiện "${e.name}"? Ảnh đã chụp vẫn giữ trong thư mục.`)) return
                    await window.ronbooth.events.remove(e.id)
                    await load()
                  }}
                >
                  Xoá
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------- Khung ----------------
function TemplatesTab(): React.JSX.Element {
  const [list, setList] = useState<Template[]>([])
  const [edit, setEdit] = useState<Template | null>(null)
  const [ev, setEv] = useState<BoothEvent | null>(null)
  const load = async (): Promise<void> => setList(await window.ronbooth.templates.list())
  useEffect(() => {
    void load()
    void window.ronbooth.events.current().then(setEv)
    return window.ronbooth.settings.onChanged(() => void load())
  }, [])

  if (edit)
    return (
      <TemplateEditor
        value={edit}
        event={ev}
        onCancel={() => setEdit(null)}
        onSave={async (t) => {
          await window.ronbooth.templates.save(t)
          setEdit(null)
          await load()
        }}
      />
    )

  return (
    <div className="panel">
      <div className="row between">
        <h2>Khung ảnh</h2>
        <button
          className="primary"
          onClick={() =>
            setEdit({
              id: `tpl-${crypto.randomUUID().slice(0, 8)}`,
              name: 'Khung mới',
              paper: '4x6',
              orientation: 'portrait',
              background: '#ffffff',
              slots: [{ x: 0.05, y: 0.05, w: 0.9, h: 0.75 }],
              showCaption: true
            })
          }
        >
          + Tạo khung
        </button>
      </div>
      <div className="tpl-admin-grid">
        {list.map((t) => (
          <div key={t.id} className="tpl-admin-card">
            <div className="name">{t.name}</div>
            <div className="meta">
              {paperLabel(t.paper, t.orientation)} · {t.slots.length} ảnh
            </div>
            <div className="row">
              <button onClick={() => setEdit(t)}>Sửa</button>
              <button onClick={() => setEdit({ ...t, id: `tpl-${crypto.randomUUID().slice(0, 8)}`, name: `${t.name} (bản sao)` })}>Nhân bản</button>
              <button
                className="danger"
                onClick={async () => {
                  if (!window.confirm(`Xoá khung "${t.name}"?`)) return
                  await window.ronbooth.templates.remove(t.id)
                  await load()
                }}
              >
                Xoá
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------- Máy ảnh ----------------
function CameraTab(): React.JSX.Element {
  const [s, save, reload] = useSettings()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [status, setStatus] = useState<CameraStatus | null>(null)
  const [testShot, setTestShot] = useState<string | null>(null)
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [autoMsg, setAutoMsg] = useState<string | null>(null)
  useEffect(() => {
    void listVideoInputs().then(setDevices)
    void window.ronbooth.camera.status().then(setStatus)
    return window.ronbooth.camera.onAutoDetect(async ({ status, message }) => {
      setStatus(status)
      setAutoMsg(message)
      await reload()
    })
  }, [])
  if (!s) return <div />
  return (
    <div className="panel">
      <h2>Máy ảnh</h2>
      <label className="check">
        <input
          type="checkbox"
          checked={s.camera.autoDetect !== false}
          onChange={(e) => void save({ camera: { ...s.camera, autoDetect: e.target.checked } })}
        />
        Tự dò máy ảnh cắm qua USB và kết nối luôn ({isWin ? 'Canon, Sony, Lumix' : 'Canon, Sony, Nikon, Fuji, Lumix'})
      </label>
      {autoMsg && <p className="hint">{autoMsg}</p>}
      <label>
        Nguồn ảnh
        <select
          value={s.camera.driver}
          onChange={async (e) => {
            await save({ camera: { ...s.camera, driver: e.target.value as Settings['camera']['driver'] } })
            setStatus(await window.ronbooth.camera.status())
          }}
        >
          <option value="webcam">Webcam / thẻ HDMI capture (Sony, Canon qua HDMI)</option>
          <option value="canon">Canon qua USB (EDSDK)</option>
          <option value="sony">Sony qua USB (Camera Remote SDK)</option>
          {isWin && <option value="lumix">Lumix qua USB (PC Tether)</option>}
          {!isWin && <option value="gphoto2">Canon / Lumix / Nikon / Fuji qua USB (gphoto2, Mac)</option>}
        </select>
      </label>
      {s.camera.driver === 'webcam' && (
        <label>
          Thiết bị
          <select value={s.camera.webcamDeviceId ?? ''} onChange={(e) => void save({ camera: { ...s.camera, webcamDeviceId: e.target.value || undefined } })}>
            <option value="">Mặc định</option>
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || d.deviceId.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="check">
        <input type="checkbox" checked={s.camera.mirrorLiveView} onChange={(e) => void save({ camera: { ...s.camera, mirrorLiveView: e.target.checked } })} />
        Lật hình xem trước như gương (ảnh chụp vẫn giữ chiều thật)
      </label>
      <label>
        Xoay hình máy ảnh (khi gắn máy dọc), áp cho cả xem trước và ảnh chụp
        <select
          value={s.camera.rotate ?? 0}
          onChange={(e) => void save({ camera: { ...s.camera, rotate: Number(e.target.value) as 0 | 90 | 180 | 270 } })}
        >
          <option value={0}>Không xoay</option>
          <option value={90}>Xoay phải 90°</option>
          <option value={180}>Xoay 180°</option>
          <option value={270}>Xoay trái 90°</option>
        </select>
      </label>
      {s.camera.driver !== 'webcam' && (
        <>
          <label>
            Xoay riêng hình xem trước (ảnh chụp giữ nguyên)
            <select
              value={s.camera.liveRotate ?? ''}
              onChange={(e) => void save({ camera: { ...s.camera, liveRotate: e.target.value === '' ? undefined : (Number(e.target.value) as Turn) } })}
            >
              <option value="">Tự động, theo ảnh vừa chụp (đang nhận {s.camera.previewTurn ?? 0}°)</option>
              <option value={0}>Không xoay</option>
              <option value={90}>Xoay phải 90°</option>
              <option value={180}>Xoay 180°</option>
              <option value={270}>Xoay trái 90°</option>
            </select>
          </label>
          <button onClick={() => setPreview(!preview)}>{preview ? 'Tắt xem thử' : 'Xem thử hình trực tiếp'}</button>
          {preview && (
            <div className="live-test">
              <LiveView settings={s} />
            </div>
          )}
        </>
      )}
      {s.camera.driver === 'gphoto2' && (
        <p className="hint">
          Cần cài gphoto2 (trên Mac: <code>brew install gphoto2</code>). Trên máy Lumix chọn chế độ USB là PC (Tether). Máy Canon (vd. EOS M50)
          không cần cài thêm gì. Tắt Photos, Image Capture, EOS Utility, Evoto, LUMIX Tether trước khi kết nối.
        </p>
      )}
      {isWin && s.camera.driver === 'sony' && (
        <p className="hint">
          Lần đầu dùng máy Sony trên máy tính này: bấm <b>Cài driver Sony</b> và chọn Yes khi Windows hỏi. Trên máy ảnh bật PC Remote, cách
          kết nối USB, nơi lưu ảnh là PC Only. Tắt Imaging Edge trước khi kết nối.
        </p>
      )}
      {isWin && s.camera.driver === 'lumix' && (
        <p className="hint">
          Không cần cài driver. Trên máy Lumix chọn chế độ USB là <b>PC(Tether)</b>, chất lượng ảnh JPEG hoặc RAW+JPEG, nên để thẻ nhớ trong
          máy. Tắt LUMIX Tether, LUMIX Webcam, Lightroom trước khi kết nối.
        </p>
      )}
      {s.camera.driver !== 'webcam' && (
        <div className="row">
          {isWin && s.camera.driver === 'sony' && (
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  window.alert(await window.ronbooth.camera.installSonyDriver())
                } catch (e) {
                  window.alert((e as Error).message)
                }
                setBusy(false)
              }}
            >
              Cài driver Sony
            </button>
          )}
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setStatus(await window.ronbooth.camera.connect())
              setBusy(false)
            }}
          >
            Kết nối
          </button>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                setTestShot(await window.ronbooth.camera.capture())
              } catch (e) {
                window.alert((e as Error).message)
              }
              setBusy(false)
            }}
          >
            Chụp thử
          </button>
        </div>
      )}
      {s.camera.driver !== 'webcam' && <CameraControls driver={s.camera.driver} />}
      {status && (
        <p className={status.connected ? 'ok' : 'err'}>
          {status.connected ? `Đã kết nối ${status.model ?? ''}` : `Chưa kết nối${status.message ? `: ${status.message}` : ''}`}
        </p>
      )}
      {testShot && <img className="test-shot" src={testShot} alt="" />}
    </div>
  )
}

// ---------------- Máy in ----------------
function PrinterTab(): React.JSX.Element {
  const [s, save] = useSettings()
  const [printers, setPrinters] = useState<{ name: string; isDefault: boolean }[]>([])
  useEffect(() => {
    void window.ronbooth.printer.list().then(setPrinters)
  }, [])
  if (!s) return <div />
  const adjust = (paper: PaperKind): { adjust?: PrintAdjust; onAdjust: (v: PrintAdjust | undefined) => Promise<void> } => ({
    adjust: s.printer.adjust?.[paper],
    onAdjust: (v) => save({ printer: { ...s.printer, adjust: { ...s.printer.adjust, [paper]: v } } })
  })
  return (
    <div className="panel">
      <h2>Máy in</h2>
      <label className="check">
        <input type="checkbox" checked={s.printer.enabled} onChange={(e) => void save({ printer: { ...s.printer, enabled: e.target.checked } })} />
        Bật in ảnh
      </label>
      <div className="printer-pair">
        <PrinterBox
          title="Máy in chính"
          sub="Khung 4x6 (không cắt)"
          printers={printers}
          value={{ name: s.printer.name, cupsPageSize: s.printer.cupsPageSize, devmode: s.printer.devmode }}
          onChange={(v) => void save({ printer: { ...s.printer, name: v.name, cupsPageSize: v.cupsPageSize, devmode: v.devmode } })}
          emptyLabel="Máy in mặc định của máy"
          {...adjust('4x6')}
        />
        <PrinterBox
          title="Máy in thứ 2"
          sub="Khung dải 2x6 (cắt đôi)"
          printers={printers}
          strip
          {...adjust('2x6')}
          value={s.printer.strip ?? {}}
          onChange={(v) => void save({ printer: { ...s.printer, strip: v.name || v.cupsPageSize ? v : undefined } })}
          emptyLabel="Không dùng (in ra máy in chính)"
        />
        {(['5x7', '6x8', 'A4'] as const).map((k) => (
          <PrinterBox
            key={k}
            title={`Máy in khổ ${k}`}
            sub={k === 'A4' ? 'Khung A4 để in báo (21x29,7 cm)' : `Khung ${k} (${k === '5x7' ? '13x18' : '15x20'} cm)`}
            printers={printers}
            value={s.printer.sizes?.[k] ?? {}}
            onChange={(v) =>
              void save({ printer: { ...s.printer, sizes: { ...s.printer.sizes, [k]: v.name || v.cupsPageSize ? v : undefined } } })
            }
            emptyLabel="Không dùng (in ra máy in chính)"
            inches={paperInches(k)}
            {...adjust(k)}
          />
        ))}
        {s.printer.sizes?.A4?.name && (
          <PrinterBox
            title="Máy in A4 thứ 2"
            sub="In song song: app chia tờ A4 cho máy đang rảnh, máy lỗi thì chuyển sang máy kia. Căn chỉnh khi in dùng chung cho cả hai máy."
            printers={printers.filter((p) => p.name !== s.printer.sizes?.A4?.name)}
            value={s.printer.a4Second ?? {}}
            onChange={(v) => void save({ printer: { ...s.printer, a4Second: v.name ? v : undefined } })}
            emptyLabel="Không dùng (chỉ in một máy)"
            inches={paperInches('A4')}
            {...adjust('A4')}
          />
        )}
      </div>
      <p className="hint">
        Khung dải 2x6 tự in ra máy in thứ 2, khung 4x6 ra máy in chính. Có thể là cùng một máy DNP:
        trên Mac chọn cùng máy in, khổ giấy có &quot;div2&quot; (cắt đôi) cho máy in thứ 2. Trên Windows app tự bật cắt đôi cho khung dải và tắt cho khung khác.
        Nếu máy vẫn không cắt, bấm Cài đặt driver ở máy in thứ 2, bật &quot;2inch cut&quot;; ở máy in chính cũng bấm Cài đặt driver và để &quot;2inch cut&quot; tắt. Khung nào đã chọn &quot;Máy in riêng&quot; trong mục Khung ảnh
        thì vẫn theo máy in riêng đó. Khung A4 cần máy in có khổ A4; máy in thường chừa lề trắng khoảng 3 mm nên viền khung sát mép sẽ mất:
        thu nhỏ khung trong Căn chỉnh khi in (thử 96%), hoặc bấm Cài đặt driver ở ô Máy in khổ A4 rồi bật &quot;Borderless&quot; để in tràn viền.
      </p>
      <PrinterDrivers onChanged={() => void window.ronbooth.printer.list().then(setPrinters)} />
    </div>
  )
}

function PrinterBox({
  title,
  sub,
  printers,
  value,
  onChange,
  emptyLabel,
  strip,
  inches,
  adjust,
  onAdjust
}: {
  title: string
  sub: string
  printers: { name: string; isDefault: boolean }[]
  value: PrinterChoice
  onChange: (v: PrinterChoice) => void
  emptyLabel: string
  strip?: boolean
  inches?: [number, number]
  adjust?: PrintAdjust
  onAdjust: (v: PrintAdjust | undefined) => Promise<void>
}): React.JSX.Element {
  const [platform, setPlatform] = useState('')
  const [sizes, setSizes] = useState<{ value: string; label: string; isDefault: boolean }[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    void window.ronbooth.app.platform().then(setPlatform)
  }, [])
  const [model, setModel] = useState<string | null>(null)
  useEffect(() => {
    if (platform === 'darwin' || platform === 'win32') void window.ronbooth.printer.pageSizes(value.name).then(setSizes)
    if (platform === 'darwin') void window.ronbooth.printer.model(value.name).then(setModel)
  }, [platform, value.name])
  // Windows: máy in thứ 2 để trống vẫn in thử được, ra máy in chính có cắt đôi.
  const off = (strip ? platform !== 'win32' : !!inches) && !value.name && !value.cupsPageSize
  const test = async (image: string): Promise<void> => {
    setMsg('Đang gửi lệnh in thử…')
    const r = await window.ronbooth.printer.test(value.name, value.cupsPageSize, strip, inches, image, value.devmode, value.cupsOptions)
    setMsg(r.ok ? `Đã gửi lệnh in thử${r.note ? `: ${r.note}` : ''}` : `Lỗi: ${r.error}`)
  }
  const [presetting, setPresetting] = useState(false)
  const a4 = paperOf(inches ?? [4, 6], strip) === 'A4'
  const [alts, setAlts] = useState<PresetAlt[]>([])
  const preset = async (patch: Partial<PrintSetup>): Promise<void> => {
    // Đã có cài đặt lưu sẵn thì mục chưa biết được giữ nguyên như trong bảng của driver.
    const q: Partial<PrintSetup> = { ...(value.devmode ? {} : DEFAULT_SETUP), ...value.setup, ...patch }
    setPresetting(true)
    setAlts([])
    setMsg('Đang đặt cài đặt in…')
    try {
      const r = await window.ronbooth.printer.preset(value.name, q, value.devmode)
      if (r.error || !(r.devmode || r.cupsOptions)) return setMsg(`Lỗi: ${r.error ?? 'Driver không trả về cài đặt'}`)
      const reply = { ...r, applied: r.applied ?? {} }
      // Windows: khổ giấy đã nằm trong cài đặt vừa lưu; bỏ khổ chọn riêng để không giữ lại khổ tràn viền.
      onChange({ ...value, name: r.printer || value.name, cupsPageSize: r.cupsPageSize, devmode: r.devmode, cupsOptions: r.cupsOptions, setup: appliedSetup(q, reply) })
      setAlts(r.alts ?? [])
      setMsg(`${presetNote(q, reply, platform === 'darwin')} Bấm In thử để xem và bấm giờ.`)
    } finally {
      setPresetting(false)
    }
  }
  return (
    <div className="printer-box">
      <h3>{title}</h3>
      <p className="hint">{sub}</p>
      <label>
        Máy in
        <select value={value.name ?? ''} onChange={(e) => onChange({ ...value, name: e.target.value || undefined, devmode: undefined, cupsOptions: undefined, setup: undefined })} disabled={presetting}>
          <option value="">{emptyLabel}</option>
          {printers.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
              {p.isDefault ? ' (mặc định)' : ''}
            </option>
          ))}
        </select>
      </label>
      {model && /generic/i.test(model) && (
        <p className="warn">
          Máy in này đang dùng driver chung &quot;{model}&quot;, máy in ảnh sẽ không in được. Cài driver của hãng (mục Cài driver máy in bên dưới), rồi
          vào Cài đặt hệ thống, Máy in, xoá máy in này và thêm lại, chọn đúng driver của hãng.
        </p>
      )}
      {sizes.length > 0 && (
        <label>
          Khổ giấy của driver
          <select value={value.cupsPageSize ?? ''} onChange={(e) => onChange({ ...value, cupsPageSize: e.target.value || undefined, setup: value.setup && { ...value.setup, borderless: undefined } })}>
            <option value="">Khổ mặc định của driver</option>
            {sizes.map((z) => (
              <option key={z.value} value={z.value}>
                {z.label}
                {/div2|cut/i.test(z.value) ? ' (cắt đôi)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {(platform === 'win32' || platform === 'darwin') && a4 && (
        <div>
          <div className="row wrap">
            <label>
              Chất lượng in
              <select value={value.setup?.quality ?? ''} disabled={!value.name || presetting} onChange={(e) => void preset({ quality: e.target.value as PrintQuality })}>
                <option value="" disabled>Theo máy in</option>
                {(Object.keys(QUALITY_LABEL) as PrintQuality[]).map((q) => (
                  <option key={q} value={q}>{QUALITY_LABEL[q]}</option>
                ))}
              </select>
            </label>
            <label>
              Loại giấy
              <select value={value.setup?.media ?? ''} disabled={!value.name || presetting} onChange={(e) => void preset({ media: e.target.value as PrintMedia })}>
                <option value="" disabled>Theo máy in</option>
                {(Object.keys(MEDIA_LABEL) as PrintMedia[]).map((m) => (
                  <option key={m} value={m}>{MEDIA_LABEL[m]}</option>
                ))}
              </select>
            </label>
            <label>
              Viền
              <select
                value={value.setup?.borderless === undefined ? '' : value.setup.borderless ? 'on' : 'off'}
                disabled={!value.name || presetting}
                onChange={(e) => void preset({ borderless: e.target.value === 'on' })}
              >
                <option value="" disabled>Theo máy in</option>
                <option value="off">Chừa lề trắng</option>
                <option value="on">In tràn viền</option>
              </select>
            </label>
          </div>
          {alts.length > 0 && (
            <>
              <p className="warn">Máy in chỉ cho tràn viền với:</p>
              {alts.map((x) => (
                <button key={x.media} disabled={presetting} onClick={() => void preset({ ...x, borderless: true })}>
                  {altLabel(x)}
                </button>
              ))}
            </>
          )}
          <p className="hint">In báo nhanh nhất: Nhanh, Giấy thường, Chừa lề trắng. Chọn một mục thì app đặt luôn cả ba và in một mặt.</p>
          {value.cupsOptions && (
            <>
              <button onClick={() => onChange({ ...value, cupsPageSize: undefined, cupsOptions: undefined, setup: undefined })}>Bỏ cài đặt đã lưu</button>
              <p className="hint">Đang dùng cài đặt đã lưu riêng cho khung A4: {value.cupsOptions.join(', ')}.</p>
            </>
          )}
        </div>
      )}
      {platform === 'win32' && (
        <div>
          <button
            onClick={async () => {
              setMsg('Đang mở bảng cài đặt của driver…')
              const r = await window.ronbooth.printer.driverSetup(value.name, value.devmode)
              if (r.error) return setMsg(`Lỗi: ${r.error}`)
              if (!r.devmode) return setMsg(null)
              setAlts([])
              const name = r.printer || value.name
              // Khung A4: đọc lại để ba ô ở trên hiện đúng những gì vừa chọn trong bảng của driver.
              const now = a4 ? (await window.ronbooth.printer.preset(name, {}, r.devmode)).now : undefined
              onChange({ ...value, name, devmode: r.devmode, setup: now })
              setMsg(`Đã lưu cài đặt driver cho loại khung này${now ? (now.borderless ? ', đang in tràn viền' : ', đang chừa lề trắng') : ''}`)
            }}
          >
            Cài đặt driver…
          </button>
          {value.devmode && <button onClick={() => onChange({ ...value, devmode: undefined, setup: undefined })}>Bỏ cài đặt đã lưu</button>}
          <p className="hint">
            {value.devmode ? 'Đang dùng cài đặt driver đã lưu riêng cho loại khung này.' : strip ? 'Máy không tự cắt? Bấm nút này, bật "2inch cut" rồi bấm OK.' : 'Cài đặt riêng cho loại khung này, không ảnh hưởng khung khác.'}
          </p>
        </div>
      )}
      <button disabled={off} onClick={() => void test(testPage(inches ?? [4, 6], !!strip))}>
        In thử
      </button>
      {msg && <p>{msg}</p>}
      <PrintAdjustBox paper={paperOf(inches ?? [4, 6], strip)} value={adjust} onChange={onAdjust} onTest={test} />
    </div>
  )
}

/** Link album cả sự kiện trên trang web: chép gửi chủ tiệc, hoặc đổi link khi lỡ gửi nhầm. */
function EventWebAlbum({ eventId }: { eventId: string }): React.JSX.Element | null {
  const [link, setLink] = useState<WebLink | null>(null)
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    void window.ronbooth.settings.get().then(async (s) => {
      if (s.share.qrSource !== 'web') return
      const r = await window.ronbooth.share.albumLink(eventId)
      setLink(r.web ? r : { url: null, note: r.note })
    })
  }, [eventId])
  if (!link) return null
  const savePassword = async (password: string): Promise<void> => {
    const err = await window.ronbooth.share.albumPassword(eventId, password)
    setMsg(err ?? (password ? 'Đã lưu mật khẩu. Trang album có nút Tải tất cả ảnh.' : 'Đã tắt nút tải tất cả ảnh.'))
    if (err) return
    setPw('')
    setLink({ ...link, download: !!password })
  }
  return (
    <div>
      <p className="hint">Album cả sự kiện trên trang web, gồm các lượt chụp đã đưa lên web:</p>
      {link.url && (
        <div className="row">
          <code className="album-link">{link.url}</code>
          <button
            className="ghost"
            onClick={() => void navigator.clipboard.writeText(link.url!).then(() => setMsg('Đã chép link.'), () => setMsg('Không chép được, hãy chọn link rồi chép tay.'))}
          >
            Chép link
          </button>
          <button
            className="ghost"
            onClick={async () => {
              if (!window.confirm('Đổi link album? Link và mã QR album cũ sẽ không mở được nữa.')) return
              const r = await window.ronbooth.share.albumRenew(eventId)
              setLink({ ...link, url: r.url, note: null })
              setMsg(r.note ?? 'Đã đổi link album.')
            }}
          >
            Đổi link
          </button>
        </div>
      )}
      {link.url && !link.note && (
        <>
          <label>
            Mật khẩu để tải tất cả ảnh của album một lần ({link.download ? 'đang bật, nhập để đổi' : 'chưa đặt nên nút tải tất cả đang ẩn'})
            <input type="text" value={pw} maxLength={100} placeholder="Ít nhất 6 ký tự" onChange={(e) => setPw(e.target.value)} />
          </label>
          <div className="row">
            <button className="ghost" disabled={pw.trim().length < 6} onClick={() => void savePassword(pw.trim())}>
              Lưu mật khẩu
            </button>
            {link.download && (
              <button className="ghost" onClick={() => void savePassword('')}>
                Tắt tải tất cả
              </button>
            )}
          </div>
        </>
      )}
      {link.note && <p className="err">{link.note}</p>}
      {msg && <p className="hint">{msg}</p>}
    </div>
  )
}

// ---------------- Chia sẻ ----------------
/** Tình trạng gửi ảnh lên trang web, tự làm mới. */
function WebStatus(): React.JSX.Element | null {
  const [st, setSt] = useState<WebAlbumStatus | null>(null)
  useEffect(() => {
    const load = (): void => void window.ronbooth.share.webStatus().then(setSt)
    load()
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [])
  if (!st) return null
  if (!st.signedIn) return <p className="err">Booth chưa đăng nhập bằng email, vào tab Bản quyền để đăng nhập.</p>
  return (
    <>
      {st.error && <p className="err">{st.error}</p>}
      <p className={st.waiting ? 'hint' : 'ok'}>
        {st.waiting ? `Còn ${st.waiting} lượt chụp đang chờ đưa lên web.` : st.lastOk ? 'Mọi lượt chụp đã lên web.' : 'Không có lượt chụp nào đang chờ.'}
      </p>
    </>
  )
}

function ShareTab(): React.JSX.Element {
  const [s, save] = useSettings()
  const [info, setInfo] = useState<ShareInfo | null>(null)
  const [qr, setQr] = useState<string | null>(null)
  const [draft, setDraft] = useState<Settings['share'] | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  useEffect(() => {
    void window.ronbooth.share.info().then(setInfo)
  }, [])
  useEffect(() => {
    if (s && !draft) setDraft(s.share)
  }, [s, draft])
  // Booth vừa được chuyển sang trang web trong lúc đang mở mục này: bấm Lưu không được đổi ngược lại.
  const source = s?.share.qrSource
  useEffect(() => setDraft((d) => d && { ...d, qrSource: source }), [source])
  useEffect(() => {
    if (!info?.wifiName) return setQr(null)
    // Mã QR Wi‑Fi chuẩn: điện thoại quét là tự kết nối.
    const esc = (v: string): string => v.replace(/([\\;,:"])/g, '\\$1')
    const payload = `WIFI:T:${info.wifiPassword ? 'WPA' : 'nopass'};S:${esc(info.wifiName)};P:${esc(info.wifiPassword ?? '')};;`
    void QRCode.toDataURL(payload, { margin: 1, width: 300 }).then(setQr)
  }, [info])
  if (!s || !draft) return <div />
  return (
    <div className="panel">
      <h2>Chia sẻ ảnh qua QR</h2>
      <p className="hint">
        Máy tính chạy RonBooth mở một trang web nhỏ trong mạng Wi‑Fi tại sự kiện. Khách kết nối Wi‑Fi đó rồi quét QR là tải được ảnh, không cần
        internet. Nên dùng một router Wi‑Fi riêng mang theo.
      </p>
      <label className="check">
        <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />
        Bật chia sẻ QR
      </label>
      <fieldset>
        <legend>Mã QR từng tấm ảnh mở tới</legend>
        <label className="check">
          <input type="radio" checked={(draft.qrSource ?? 'local') === 'local'} onChange={() => setDraft({ ...draft, qrSource: 'local' })} />
          Trang tải ảnh trên máy này: khách phải vào cùng Wi‑Fi, không cần internet
        </label>
        <label className="check">
          <input type="radio" checked={draft.qrSource === 'web'} onChange={() => setDraft({ ...draft, qrSource: 'web' })} />
          Trang web tải ảnh: khách dùng 4G hay Wi‑Fi nào cũng mở được
        </label>
        {draft.qrSource === 'web' && (
          <>
            <p className="hint">
              Mỗi lượt chụp có một link riêng, chỉ người có mã QR mới mở được. Booth cần có internet và đã đăng nhập ở tab Bản quyền. Mất mạng thì mã QR
              vẫn hiện, ảnh tự lên khi có mạng lại. Ảnh lẻ được thu nhỏ còn cạnh dài 2400 px. Xoá ảnh trong Admin thì ảnh trên web cũng bị xoá.
              Đổi thời gian giữ ảnh chỉ áp dụng cho lượt chụp mới.
            </p>
            <label>
              Giữ ảnh trên web
              <select value={draft.webKeepDays ?? 0} onChange={(e) => setDraft({ ...draft, webKeepDays: Number(e.target.value) })}>
                {[...new Set([0, 30, 90, 180, 365, draft.webKeepDays ?? 0])]
                  .sort((a, b) => a - b)
                  .map((d) => (
                    <option key={d} value={d}>
                      {d ? `${d} ngày rồi tự xoá` : 'Không tự xoá'}
                    </option>
                  ))}
              </select>
            </label>
            <WebStatus />
          </>
        )}
        <label className="check">
          <input type="radio" checked={draft.qrSource === 'drive'} onChange={() => setDraft({ ...draft, qrSource: 'drive' })} />
          Ảnh trên Google Drive: khách dùng 4G hay Wi‑Fi nào cũng mở được
        </label>
        {draft.qrSource === 'drive' && (
          <p className="hint">
            Cần: thư mục album Google Drive ở tab Album, máy có internet, và thư mục gốc trên Drive đã chia sẻ &quot;Bất kỳ ai có đường liên kết&quot;
            (nếu không khách sẽ bị hỏi đăng nhập). Mỗi ảnh mất vài giây đến khoảng 1 phút để lên Drive; lâu hơn thì app tự dùng mã của máy này.
          </p>
        )}
      </fieldset>
      <div className="row">
        <label>
          Tên Wi‑Fi hiển thị cho khách
          <input value={draft.wifiName} onChange={(e) => setDraft({ ...draft, wifiName: e.target.value })} />
        </label>
        <label>
          Mật khẩu Wi‑Fi
          <input value={draft.wifiPassword} onChange={(e) => setDraft({ ...draft, wifiPassword: e.target.value })} />
        </label>
        <label>
          Cổng
          <input type="number" value={draft.port} onChange={(e) => setDraft({ ...draft, port: Number(e.target.value) })} />
        </label>
      </div>
      <button
        className="primary"
        onClick={async () => {
          setSaved(null)
          await save({ share: draft })
          setInfo(await window.ronbooth.share.restart())
          setSaved(
            `Đã lưu lúc ${new Date().toLocaleTimeString('vi-VN')}. Mã QR từng ảnh sẽ mở ${draft.qrSource === 'drive' ? 'ảnh trên Google Drive' : draft.qrSource === 'web' ? 'trang web tải ảnh' : 'trang tải ảnh trên máy này'}.`
          )
        }}
      >
        Lưu và khởi động lại
      </button>
      {saved && <p className="ok">{saved}</p>}
      <p className={info?.url ? 'ok' : 'err'}>{info?.url ? `Đang chạy tại ${info.url}` : 'Chưa chạy (kiểm tra đã kết nối mạng LAN/Wi‑Fi chưa)'}</p>
      {qr && (
        <div>
          <p>QR kết nối Wi‑Fi (có thể in ra để cạnh booth):</p>
          <img className="qr" src={qr} alt="QR Wi‑Fi" />
        </div>
      )}
    </div>
  )
}

// ---------------- Ảnh đã chụp ----------------
function GalleryTab(): React.JSX.Element {
  const [events, setEvents] = useState<BoothEvent[]>([])
  const [eventId, setEventId] = useState<string>('')
  const [sessions, setSessions] = useState<SessionRecord[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [msg, setMsg] = useState<string | null>(null)
  const reload = (): void => {
    if (eventId) void window.ronbooth.session.list(eventId).then(setSessions)
    setPicked(new Set())
  }
  const remove = async (ids: string[]): Promise<void> => {
    if (!ids.length) return
    const ok = window.confirm(
      `Xoá ${ids.length} lượt chụp? Ảnh sẽ vào Thùng rác của máy, vẫn lấy lại được tới khi bạn dọn Thùng rác. Ảnh đã đưa lên album Drive/NAS không bị xoá.`
    )
    if (!ok) return
    const n = await window.ronbooth.session.remove(eventId, ids)
    setMsg(`Đã chuyển ${n} lượt chụp vào Thùng rác`)
    reload()
  }
  useEffect(() => {
    void (async () => {
      const [e, s] = await Promise.all([window.ronbooth.events.list(), window.ronbooth.settings.get()])
      setEvents(e)
      setEventId(s.currentEventId ?? e[0]?.id ?? '')
    })()
  }, [])
  useEffect(() => {
    reload()
    setMsg(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId])
  return (
    <div className="panel">
      <div className="row between">
        <h2>Ảnh đã chụp</h2>
        <button onClick={() => void window.ronbooth.session.openFolder(eventId)}>Mở thư mục ảnh</button>
      </div>
      <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
        {events.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      <div className="row">
        <button disabled={!picked.size} onClick={() => void remove([...picked])}>
          Xoá {picked.size || ''} lượt đã chọn
        </button>
        <button disabled={!sessions.length} onClick={() => void remove(sessions.map((x) => x.id))}>
          Xoá tất cả ảnh của sự kiện này
        </button>
      </div>
      {msg && <p className="ok">{msg}</p>}
      <p>
        {sessions.length} lượt chụp, {sessions.reduce((n, s) => n + s.printed, 0)} tờ đã in
      </p>
      <table>
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                checked={!!sessions.length && picked.size === sessions.length}
                onChange={(e) => setPicked(new Set(e.target.checked ? sessions.map((x) => x.id) : []))}
              />
            </th>
            <th>Ảnh</th>
            <th>Thời gian</th>
            <th>Số ảnh</th>
            <th>Đã in</th>
            <th>Mã</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id}>
              <td>
                <input
                  type="checkbox"
                  checked={picked.has(s.id)}
                  onChange={(e) => {
                    const n = new Set(picked)
                    if (e.target.checked) n.add(s.id)
                    else n.delete(s.id)
                    setPicked(n)
                  }}
                />
              </td>
              <td>
                <SessionThumb rec={s} />
              </td>
              <td>{new Date(s.createdAt).toLocaleString('vi-VN')}</td>
              <td>
                {s.photoFiles.length}
                {s.gifFile ? ' + GIF' : ''}
              </td>
              <td>{s.printed}</td>
              <td>
                <code>{s.id}</code>
              </td>
              <td>
                <button className="danger" onClick={() => void remove([s.id])}>
                  Xoá
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SessionThumb({ rec }: { rec: SessionRecord }): React.JSX.Element {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    void window.ronbooth.session.image(rec.eventId, rec.id, 160).then(setSrc)
  }, [rec])
  return src ? <img className="sess-thumb" src={src} alt="" /> : <span className="sess-thumb" />
}

// ---------------- Hệ thống ----------------
function SystemTab(): React.JSX.Element {
  const [s, save] = useSettings()
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  if (!s) return <div />
  return (
    <div className="panel">
      <h2>Hệ thống</h2>
      <UpdateSection />
      <RemoteSection />
      <label>
        Tự quay về màn chào sau (giây không thao tác)
        <input type="number" min={15} value={s.idleResetSec} onChange={(e) => void save({ idleResetSec: Number(e.target.value) })} />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={s.kiosk}
          onChange={async (e) => {
            await window.ronbooth.app.setKiosk(e.target.checked)
            await save({})
          }}
        />
        Chế độ kiosk (toàn màn hình, khoá thoát)
      </label>
      <p className="hint">Bật tắt nhanh: phím F11, hoặc bấm ổ khoá ở góc dưới bên phải màn chào. Khi tắt cần nhập PIN.</p>
      <div className="row">
        <label>
          Mã PIN quản trị mới
          <input type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
        </label>
        <button
          disabled={pin.length < 4}
          onClick={async () => {
            await save({ adminPin: pin })
            setPin('')
            setMsg('Đã đổi mã PIN')
          }}
        >
          Đổi PIN
        </button>
      </div>
      {msg && <p className="ok">{msg}</p>}
      <p className="hint">Mã PIN mặc định là 1234. Mở trang quản trị bằng cách chạm 5 lần vào góc trên bên trái màn chào.</p>
      <button className="danger" onClick={() => void window.ronbooth.app.quit()}>
        Thoát RonBooth
      </button>
    </div>
  )
}
