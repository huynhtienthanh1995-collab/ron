import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { LicenseStatus } from '@shared/types'
import { PUBLIC_KEY } from './license-pubkey'

export const TRIAL_DAYS = 7
const DAY = 24 * 60 * 60 * 1000

/** Nội dung một key: cấp cho ai, cho máy nào ('*' = máy nào cũng được), hết hạn khi nào (0 = vĩnh viễn). */
export interface KeyPayload {
  n: string
  m: string
  e: number
  i: number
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
): { ok: true; payload: KeyPayload } | { ok: false; reason: string } {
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
  if (payload.e && payload.e < now) return { ok: false, reason: 'Key đã hết hạn.' }
  return { ok: true, payload }
}

interface LicenseFile {
  trialStart?: number
  lastSeen?: number
  key?: string
  name?: string
  phone?: string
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

  status(now = Date.now()): LicenseStatus {
    const d = this.read()
    const base = { machineCode: this.code, name: d.name, phone: d.phone }
    if (d.key) {
      const r = verifyKey(d.key, this.code, now, this.publicKey)
      if (r.ok) return { ...base, state: 'licensed', licensedTo: r.payload.n, expiresAt: r.payload.e || undefined }
    }
    const shadow = this.shadowStart()
    const start = Math.min(d.trialStart ?? Infinity, shadow ?? Infinity)
    if (!Number.isFinite(start)) return { ...base, state: 'unregistered', trialDays: TRIAL_DAYS }
    // Đồng hồ máy bị chỉnh lùi thì vẫn tính theo lần mở gần nhất.
    const t = Math.max(now, d.lastSeen ?? 0)
    if (t > (d.lastSeen ?? 0)) this.write({ ...d, trialStart: start, lastSeen: t })
    const endsAt = start + TRIAL_DAYS * DAY
    if (t < endsAt) return { ...base, state: 'trial', trialEndsAt: endsAt, daysLeft: Math.ceil((endsAt - t) / DAY) }
    return { ...base, state: 'expired', trialEndsAt: endsAt }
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
