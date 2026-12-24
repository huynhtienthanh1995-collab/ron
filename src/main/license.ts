import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { LicenseStatus } from '@shared/types'
import { PUBLIC_KEY } from './license-pubkey'

export const TRIAL_DAYS = 7
/** Địa chỉ máy chủ tài khoản (NAS). Để trống thì dùng thử tính trên máy, không cần đăng ký email. */
export const DEFAULT_SERVER = 'https://ronentertainment.synology.me:8443'
const DAY = 24 * 60 * 60 * 1000

/** Nội dung một key: cấp cho ai, cho máy nào ('*' = máy nào cũng được), hết hạn khi nào (0 = vĩnh viễn). */
export interface KeyPayload {
  n: string
  m: string
  e: number
  i: number
  /** 1 = key dùng thử (cấp từ máy chủ tài khoản). */
  t?: number
  /** Email tài khoản (key cấp từ máy chủ). */
  a?: string
}

const b64u = (b: Buffer): string => b.toString('base64url')

/** Mã máy: rút gọn từ mã phần cứng của máy, dạng XXXX-XXXX-XXXX. */
export function machineCode(rawId = rawMachineId()): string {
  const h = crypto.createHash('sha256').update(`ronbooth:${rawId}`).digest('hex').slice(0, 12).toUpperCase()
  return `${h.slice(0, 4)}-${h.slice(4, 8)}-${h.slice(8)}`
}

function rawMachineId(): string {
  try {
    if (process.platform === 'darwin') {
      const out = execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8' })
      const m = /"IOPlatformUUID" = "([^"]+)"/.exec(out)
      if (m) return m[1]
    } else if (process.platform === 'win32') {
      const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8' })
      const m = /MachineGuid\s+REG_SZ\s+(\S+)/.exec(out)
      if (m) return m[1]
    }
  } catch {
    /* dùng tên máy bên dưới */
  }
  return `${os.hostname()}|${os.userInfo().username}`
}

/** Ký một key bằng khoá bí mật (chỉ máy của chủ phần mềm có). */
export function signKey(payload: KeyPayload, privateKeyPem: string): string {
  const body = Buffer.from(JSON.stringify(payload))
  const sig = crypto.sign(null, body, privateKeyPem)
  return `RB1.${b64u(body)}.${b64u(sig)}`
}

/** Kiểm tra key: đúng chữ ký, đúng máy, còn hạn. Trả về nội dung key hoặc lý do sai. */
export function verifyKey(
  key: string,
  code: string,
  now = Date.now(),
  publicKeyPem = PUBLIC_KEY
): { ok: true; payload: KeyPayload } | { ok: false; reason: string; payload?: KeyPayload } {
  const parts = key.replace(/\s+/g, '').split('.')
  if (parts.length !== 3 || parts[0] !== 'RB1') return { ok: false, reason: 'Key không đúng định dạng.' }
  let payload: KeyPayload
  try {
    const body = Buffer.from(parts[1], 'base64url')
    if (!crypto.verify(null, body, publicKeyPem, Buffer.from(parts[2], 'base64url'))) {
      return { ok: false, reason: 'Key không hợp lệ.' }
    }
    payload = JSON.parse(body.toString('utf8')) as KeyPayload
  } catch {
    return { ok: false, reason: 'Key không hợp lệ.' }
  }
  if (payload.m !== '*' && payload.m !== code) return { ok: false, reason: 'Key này cấp cho máy khác.' }
  if (payload.e && payload.e < now) return { ok: false, reason: 'Key đã hết hạn.', payload }
  return { ok: true, payload }
}

interface LicenseFile {
  trialStart?: number
  lastSeen?: number
  key?: string
  name?: string
  phone?: string
  /** Máy chủ tài khoản riêng của máy này (ghi đè DEFAULT_SERVER). */
  server?: string
  /** Tài khoản email đã đăng nhập trên máy chủ. */
  account?: { email: string; token: string }
  /** Máy chủ báo máy này là máy chính. */
  manager?: boolean
}

/**
 * Bản quyền của máy này: thời gian dùng thử (lưu ở hai nơi để khó xoá lại từ đầu)
 * và key đã kích hoạt.
 */
export class License {
  private readonly code: string
  constructor(
    private readonly file: string,
    private readonly shadowFile = path.join(os.homedir(), '.ronbooth-t'),
    code?: string,
    private readonly publicKey = PUBLIC_KEY
  ) {
    this.code = code ?? machineCode()
  }

  private read(): LicenseFile {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8')) as LicenseFile
    } catch {
      return {}
    }
  }

  private shadowStart(): number | undefined {
    try {
      const v = Number(fs.readFileSync(this.shadowFile, 'utf8').trim())
      return v > 0 ? v : undefined
    } catch {
      return undefined
    }
  }

  private write(d: LicenseFile): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file, JSON.stringify(d, null, 2))
    if (d.trialStart) {
      try {
        fs.writeFileSync(this.shadowFile, String(d.trialStart))
      } catch {
        /* không ghi được bản phụ thì thôi */
      }
    }
  }

  private server(d: LicenseFile): string {
    return (d.server ?? DEFAULT_SERVER).replace(/\/+$/, '')
  }

  status(now = Date.now()): LicenseStatus {
    const d = this.read()
    // Đồng hồ máy bị chỉnh lùi thì vẫn tính theo lần mở gần nhất.
    const t = Math.max(now, d.lastSeen ?? 0)
    if (t - (d.lastSeen ?? 0) > 60000 && (d.key || d.trialStart)) this.write({ ...d, lastSeen: t })
    const server = this.server(d) || undefined
    const base = { machineCode: this.code, name: d.name, phone: d.phone, email: d.account?.email, manager: !!d.account && d.manager === true, server }
    if (d.key) {
      const r = verifyKey(d.key, this.code, t, this.publicKey)
      const p = r.payload
      if (r.ok && p?.t) return { ...base, state: 'trial', trialEndsAt: p.e, daysLeft: Math.ceil((p.e - t) / DAY) }
      if (r.ok && p) return { ...base, state: 'licensed', licensedTo: p.n, expiresAt: p.e || undefined }
      if (p && d.account) return { ...base, state: 'expired', trialEndsAt: p.t ? p.e : undefined, expiresAt: p.t ? undefined : p.e }
    }
    if (d.account) return { ...base, state: 'expired' }
    const shadow = this.shadowStart()
    const start = Math.min(d.trialStart ?? Infinity, shadow ?? Infinity)
    if (!Number.isFinite(start)) return { ...base, state: 'unregistered', trialDays: TRIAL_DAYS }
    if (!d.trialStart) this.write({ ...d, trialStart: start, lastSeen: t })
    const endsAt = start + TRIAL_DAYS * DAY
    if (t < endsAt) return { ...base, state: 'trial', trialEndsAt: endsAt, daysLeft: Math.ceil((endsAt - t) / DAY) }
    return { ...base, state: 'expired', trialEndsAt: endsAt }
  }

  /** Tài khoản đang đăng nhập trên máy này, dùng cho hỗ trợ từ xa. */
  session(): { server: string; email: string; token: string; machineCode: string } | null {
    const d = this.read()
    const server = this.server(d)
    return d.account && server ? { server, ...d.account, machineCode: this.code } : null
  }

  private async call(path: string, body: object): Promise<Record<string, unknown>> {
    const server = this.server(this.read())
    if (!server) throw new Error('Chưa cấu hình máy chủ tài khoản.')
    let r: Response
    try {
      r = await fetch(server + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000)
      })
    } catch {
      throw new Error('Không kết nối được máy chủ RonBooth. Kiểm tra mạng rồi thử lại.')
    }
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (!r.ok) throw Object.assign(new Error(String(j.error ?? `Lỗi máy chủ (${r.status})`)), { status: r.status })
    return j
  }

  /** Key nhập tay (không gắn tài khoản) còn hạn thì giữ, không để key dùng thử của tài khoản thay mất. */
  private pickKey(next: string): string {
    const old = this.read().key
    if (!old) return next
    const a = verifyKey(old, this.code, Date.now(), this.publicKey)
    const b = verifyKey(next, this.code, Date.now(), this.publicKey)
    return a.ok && !a.payload.a && !a.payload.t && (!b.ok || b.payload.t) ? old : next
  }

  /** Gửi mã 6 số vào email. */
  async requestCode(email: string): Promise<void> {
    await this.call('/api/auth/request', { email })
  }

  /** Xác nhận mã: đăng nhập tài khoản, nhận key (dùng thử hoặc bản quyền) cho máy này. */
  async verifyCode(input: { email: string; code: string; name?: string; phone?: string }): Promise<LicenseStatus> {
    const j = await this.call('/api/auth/verify', { ...input, machineCode: this.code })
    const acc = j.account as { email: string; manager?: boolean }
    this.write({ ...this.read(), key: this.pickKey(String(j.key)), manager: acc.manager === true, account: { email: acc.email, token: String(j.token) }, name: input.name ?? this.read().name, phone: input.phone ?? this.read().phone })
    return this.status()
  }

  /** Lấy key mới nhất từ máy chủ (sau khi được gia hạn / bị khoá). Mất mạng thì giữ key cũ. */
  async refresh(): Promise<LicenseStatus> {
    const d = this.read()
    if (!d.account) return this.status()
    try {
      const j = await this.call('/api/license/refresh', { ...d.account, machineCode: this.code })
      this.write({ ...this.read(), key: this.pickKey(String(j.key)), manager: (j.account as { manager?: boolean })?.manager === true })
    } catch (e) {
      const status = (e as { status?: number }).status
      // Bị khoá hoặc phiên không còn hợp lệ: bỏ key để app khoá lại.
      if (status === 401 || status === 403) {
        const cur = this.read()
        delete cur.key
        delete cur.manager
        if (status === 401) delete cur.account
        this.write(cur)
      }
    }
    return this.status()
  }

  logout(): LicenseStatus {
    const d = this.read()
    delete d.account
    delete d.key
    delete d.manager
    this.write(d)
    return this.status()
  }

  /** Đăng ký dùng thử: ghi tên, số điện thoại và bắt đầu tính ngày (chỉ lần đầu). */
  startTrial(name: string, phone: string, now = Date.now()): LicenseStatus {
    const d = this.read()
    const start = Math.min(d.trialStart ?? now, this.shadowStart() ?? now)
    this.write({ ...d, name: name.trim(), phone: phone.trim(), trialStart: start, lastSeen: Math.max(now, d.lastSeen ?? 0) })
    return this.status(now)
  }

  activate(key: string, now = Date.now()): { ok: boolean; reason?: string; status: LicenseStatus } {
    const r = verifyKey(key, this.code, now, this.publicKey)
    if (!r.ok) return { ok: false, reason: r.reason, status: this.status(now) }
    this.write({ ...this.read(), key: key.replace(/\s+/g, '') })
    return { ok: true, status: this.status(now) }
  }

  /** Máy được dùng app (chụp, in) hay không. */
  usable(now = Date.now()): boolean {
    const s = this.status(now).state
    return s === 'licensed' || s === 'trial'
  }
}

/** Nơi giữ khoá bí mật để cấp key. Chỉ có trên máy của chủ phần mềm. */
export const OWNER_DIR = path.join(os.homedir(), '.ronbooth-license')
export const ownerKeyFile = (): string => path.join(OWNER_DIR, 'private.pem')

/** Cấp key trên máy chủ phần mềm và ghi lại vào sổ issued.csv. */
export function issueKey(input: { name: string; machineCode: string; days: number }, now = Date.now()): string {
  const pem = fs.readFileSync(ownerKeyFile(), 'utf8')
  const payload: KeyPayload = {
    n: input.name.trim(),
    m: input.machineCode.trim().toUpperCase() || '*',
    e: input.days > 0 ? now + input.days * DAY : 0,
    i: now
  }
  const key = signKey(payload, pem)
  const log = path.join(OWNER_DIR, 'issued.csv')
  const row = [new Date(now).toISOString(), payload.n, payload.m, payload.e ? new Date(payload.e).toISOString().slice(0, 10) : 'vĩnh viễn', key]
  fs.appendFileSync(log, row.map((v) => `"${v.replace(/"/g, '""')}"`).join(',') + '\n')
  return key
}
