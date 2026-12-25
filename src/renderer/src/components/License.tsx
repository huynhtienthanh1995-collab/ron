import { useEffect, useState } from 'react'
import type { LicenseStatus } from '@shared/types'

const fmtDate = (t?: number): string => (t ? new Date(t).toLocaleDateString('vi-VN') : '')

/** Ô nhập key kích hoạt, dùng ở màn khoá và trong Admin. */
export function ActivateForm({ onDone }: { onDone: (s: LicenseStatus) => void }): React.JSX.Element {
  const [key, setKey] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const submit = async (): Promise<void> => {
    const r = await window.ronbooth.license.activate(key)
    if (r.ok) onDone(r.status)
    else setErr(r.reason ?? 'Key không hợp lệ.')
  }
  return (
    <div className="license-form">
      <textarea rows={3} placeholder="Dán key vào đây (RB1....)" value={key} onChange={(e) => setKey(e.target.value)} />
      {err && <p className="license-err">{err}</p>}
      <button disabled={!key.trim()} onClick={() => void submit()}>
        Kích hoạt
      </button>
    </div>
  )
}

function MachineCode({ code }: { code: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <div className="machine-code">
      <span>Mã máy</span>
      <code>{code}</code>
      <button
        className="ghost"
        onClick={() => {
          void navigator.clipboard.writeText(code)
          setCopied(true)
        }}
      >
        {copied ? 'Đã chép' : 'Chép'}
      </button>
    </div>
  )
}

/** Đăng ký / đăng nhập bằng email: nhận mã 6 số qua mail rồi nhập vào. */
function EmailLogin({ onDone, onHaveKey }: { onDone: (s: LicenseStatus) => void; onHaveKey?: () => void }): React.JSX.Element {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const send = async (): Promise<void> => {
    setBusy(true)
    setErr(null)
    const r = await window.ronbooth.license.requestCode(email)
    setBusy(false)
    if (r.ok) setSent(true)
    else setErr(r.error ?? 'Không gửi được mã.')
  }
  const verify = async (): Promise<void> => {
    setBusy(true)
    setErr(null)
    const r = await window.ronbooth.license.verifyCode({ email, code, name, phone })
    setBusy(false)
    if (r.ok && r.status) onDone(r.status)
    else setErr(r.error ?? 'Mã không đúng.')
  }
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  return !sent ? (
    <>
      {onHaveKey && (
        <>
          <h1>Đăng ký dùng thử</h1>
          <p className="hint">Dùng thử đầy đủ tính năng trong 7 ngày. Đã có tài khoản thì nhập đúng email cũ để đăng nhập.</p>
        </>
      )}
      <label>
        Email (Gmail hoặc email bất kỳ)
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
      </label>
      <label>
        Tên của bạn / studio
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Số điện thoại
        <input value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} />
      </label>
      {err && <p className="license-err">{err}</p>}
      <button disabled={!emailOk || busy} onClick={() => void send()}>
        {busy ? 'Đang gửi…' : 'Gửi mã xác nhận vào email'}
      </button>
      {onHaveKey && (
        <button className="link" onClick={onHaveKey}>
          Tôi đã có key
        </button>
      )}
    </>
  ) : (
    <>
      <h1>Nhập mã xác nhận</h1>
      <p className="hint">
        Mã 6 số đã gửi tới <b>{email.trim()}</b>. Không thấy thì xem thư mục Spam / Quảng cáo.
      </p>
      <input className="otp" value={code} inputMode="numeric" maxLength={6} autoFocus onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      {err && <p className="license-err">{err}</p>}
      <button disabled={code.length !== 6 || busy} onClick={() => void verify()}>
        {busy ? 'Đang kiểm tra…' : 'Xác nhận'}
      </button>
      <div className="row between">
        <button className="link" onClick={() => setSent(false)}>
          Đổi email
        </button>
        <button className="link" disabled={busy} onClick={() => void send()}>
          Gửi lại mã
        </button>
      </div>
    </>
  )
}

/**
 * Chặn app khi chưa đăng ký dùng thử hoặc đã hết hạn dùng thử; còn lại hiện app bình thường.
 */
export function LicenseGate({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [st, setSt] = useState<LicenseStatus | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [haveKey, setHaveKey] = useState(false)
  useEffect(() => {
    void window.ronbooth.license.status().then(setSt)
    // Kiểm tra lại mỗi giờ: app chạy liền nhiều ngày vẫn khoá đúng lúc hết hạn.
    const t = setInterval(() => void window.ronbooth.license.status().then(setSt), 60 * 60 * 1000)
    return () => clearInterval(t)
  }, [])
  if (!st) return <div />
  if (st.state === 'trial' || st.state === 'licensed') return <>{children}</>
  const signup = st.state === 'unregistered'
  return (
    <div className="license-screen">
      <div className="license-card">
        <div className="brand">RonBooth</div>
        {signup && !haveKey && st.server ? (
          <EmailLogin onDone={setSt} onHaveKey={() => setHaveKey(true)} />
        ) : signup && !haveKey ? (
          <>
            <h1>Đăng ký dùng thử</h1>
            <p className="hint">Dùng thử đầy đủ tính năng trong {st.trialDays ?? 7} ngày. Sau đó nhập key để tiếp tục sử dụng.</p>
            <label>
              Tên của bạn / studio
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </label>
            <label>
              Số điện thoại
              <input value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} />
            </label>
            <button disabled={!name.trim() || phone.replace(/\D/g, '').length < 9} onClick={() => void window.ronbooth.license.startTrial(name, phone).then(setSt)}>
              Bắt đầu dùng thử
            </button>
            <button className="link" onClick={() => setHaveKey(true)}>
              Tôi đã có key
            </button>
          </>
        ) : (
          <>
            <h1>{signup ? 'Kích hoạt RonBooth' : st.expiresAt ? 'Bản quyền đã hết hạn' : 'Hết thời gian dùng thử'}</h1>
            <p className="hint">
              {st.email && <>Tài khoản <b>{st.email}</b>. </>}
              {signup ? '' : st.expiresAt ? `Bản quyền hết hạn ngày ${fmtDate(st.expiresAt)}. ` : st.trialEndsAt ? `Bản dùng thử đã hết hạn ngày ${fmtDate(st.trialEndsAt)}. ` : ''}
              {st.email
                ? 'Liên hệ RonBooth để gia hạn, sau đó bấm Kiểm tra lại. Hoặc dán key vào ô dưới.'
                : 'Gửi mã máy bên dưới cho RonBooth để nhận key, rồi dán key vào ô dưới.'}
            </p>
            {st.email && (
              <div className="row">
                <button onClick={() => void window.ronbooth.license.refresh().then(setSt)}>Kiểm tra lại</button>
                <button className="ghost" onClick={() => void window.ronbooth.license.logout().then(setSt)}>
                  Đăng nhập email khác
                </button>
              </div>
            )}
            <MachineCode code={st.machineCode} />
            <ActivateForm onDone={setSt} />
            {signup && (
              <button className="link" onClick={() => setHaveKey(false)}>
                Quay lại đăng ký dùng thử
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/** Dòng nhỏ báo đang dùng thử, đặt ở màn chờ. */
export function TrialBadge(): React.JSX.Element | null {
  const [st, setSt] = useState<LicenseStatus | null>(null)
  useEffect(() => {
    void window.ronbooth.license.status().then(setSt)
  }, [])
  if (st?.state !== 'trial') return null
  return <div className="trial-badge">Bản dùng thử · còn {st.daysLeft} ngày</div>
}

const DURATIONS: { label: string; days: number }[] = [
  { label: '1 tháng', days: 30 },
  { label: '3 tháng', days: 90 },
  { label: '6 tháng', days: 182 },
  { label: '1 năm', days: 365 },
  { label: 'Vĩnh viễn', days: 0 }
]

/** Tab Admin: tình trạng bản quyền, nhập key; trên máy chủ phần mềm có thêm phần cấp key. */
export function LicenseTab(): React.JSX.Element {
  const [st, setSt] = useState<LicenseStatus | null>(null)
  const [canIssue, setCanIssue] = useState(false)
  const [who, setWho] = useState('')
  const [code, setCode] = useState('')
  const [days, setDays] = useState(365)
  const [issued, setIssued] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    void window.ronbooth.license.status().then(setSt)
    void window.ronbooth.license.canIssue().then(setCanIssue)
  }, [])
  if (!st) return <div />
  return (
    <div className="panel">
      <h2>Bản quyền</h2>
      <MachineCode code={st.machineCode} />
      {st.state === 'licensed' && (
        <p>
          Đã kích hoạt cho <b>{st.licensedTo}</b>, {st.expiresAt ? `hạn đến ${fmtDate(st.expiresAt)}` : 'vĩnh viễn'}.
        </p>
      )}
      {st.state === 'trial' && (
        <p>
          Đang dùng thử, còn <b>{st.daysLeft} ngày</b> (đến {fmtDate(st.trialEndsAt)}).
        </p>
      )}
      {st.state === 'expired' && <p>Đã hết thời gian dùng thử.</p>}
      {st.email && (
        <div className="row">
          <span>
            Tài khoản: <b>{st.email}</b>
          </span>
          <button className="ghost" onClick={() => void window.ronbooth.license.refresh().then(setSt)}>
            Kiểm tra lại với máy chủ
          </button>
          <button
            className="ghost"
            onClick={() => {
              if (!window.confirm(`Đăng xuất ${st.email} để đăng nhập tài khoản khác?`)) return
              void window.ronbooth.license.logout().then(() => {
                location.hash = '#/'
                location.reload()
              })
            }}
          >
            Đăng xuất, dùng email khác
          </button>
        </div>
      )}
      {!st.email && st.server && (
        <>
          <h3>Đăng nhập bằng email</h3>
          <p className="hint">Cần đăng nhập để dùng hỗ trợ từ xa và trang quản lý. Key đang dùng trên máy này vẫn giữ nguyên.</p>
          <EmailLogin onDone={setSt} />
        </>
      )}
      <h3>{st.state === 'licensed' ? 'Nhập key khác (gia hạn)' : 'Nhập key'}</h3>
      <ActivateForm onDone={setSt} />

      {canIssue && (
        <>
          <h3 style={{ marginTop: 32 }}>Cấp key cho khách</h3>
          <p className="hint">Chỉ hiện trên máy của bạn (máy có khoá bí mật). Khách gửi mã máy, bạn tạo key rồi gửi lại cho khách.</p>
          <label>
            Tên khách / studio
            <input value={who} onChange={(e) => setWho(e.target.value)} />
          </label>
          <label>
            Mã máy của khách (để trống = key dùng được trên mọi máy)
            <input value={code} placeholder="XXXX-XXXX-XXXX" onChange={(e) => setCode(e.target.value.toUpperCase())} />
          </label>
          <label>
            Thời hạn
            <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {DURATIONS.map((d) => (
                <option key={d.days} value={d.days}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!who.trim()}
            onClick={() => {
              setCopied(false)
              void window.ronbooth.license.issue({ name: who, machineCode: code, days }).then(setIssued)
            }}
          >
            Tạo key
          </button>
          {issued && (
            <div className="issued-key">
              <code>{issued}</code>
              <button
                onClick={() => {
                  void navigator.clipboard.writeText(issued)
                  setCopied(true)
                }}
              >
                {copied ? 'Đã chép' : 'Chép key'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
