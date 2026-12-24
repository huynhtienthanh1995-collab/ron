import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { License, machineCode, signKey, verifyKey } from '../src/main/license'

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
const PUB = publicKey.export({ type: 'spki', format: 'pem' }).toString()
const PRIV = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const DAY = 86400000
const T0 = Date.UTC(2026, 11, 1)
const CODE = 'AAAA-BBBB-CCCC'

let dir: string
let lic: License
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lic-'))
  lic = new License(path.join(dir, 'license.json'), path.join(dir, 'shadow'), CODE, PUB)
})

describe('key bản quyền', () => {
  it('mã máy ổn định, dạng XXXX-XXXX-XXXX', () => {
    expect(machineCode('abc')).toBe(machineCode('abc'))
    expect(machineCode('abc')).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/)
  })

  it('key đúng máy thì hợp lệ, sai máy / hết hạn / bị sửa thì không', () => {
    const key = signKey({ n: 'Studio A', m: CODE, e: T0 + 30 * DAY, i: T0 }, PRIV)
    expect(verifyKey(key, CODE, T0, PUB).ok).toBe(true)
    expect(verifyKey(key, 'XXXX-XXXX-XXXX', T0, PUB)).toMatchObject({ ok: false, reason: 'Key này cấp cho máy khác.' })
    expect(verifyKey(key, CODE, T0 + 31 * DAY, PUB)).toMatchObject({ ok: false, reason: 'Key đã hết hạn.' })
    const [a, , c] = key.split('.')
    const forged = `${a}.${Buffer.from(JSON.stringify({ n: 'x', m: '*', e: 0, i: 0 })).toString('base64url')}.${c}`
    expect(verifyKey(forged, CODE, T0, PUB).ok).toBe(false)
    expect(verifyKey('abc', CODE, T0, PUB).ok).toBe(false)
  })
})

describe('dùng thử', () => {
  it('chưa đăng ký → dùng thử 7 ngày → hết hạn', () => {
    expect(lic.status(T0).state).toBe('unregistered')
    expect(lic.usable(T0)).toBe(false)
    expect(lic.startTrial('Lan', '0900', T0)).toMatchObject({ state: 'trial', daysLeft: 7, name: 'Lan' })
    expect(lic.status(T0 + 6.5 * DAY)).toMatchObject({ state: 'trial', daysLeft: 1 })
    expect(lic.status(T0 + 7 * DAY).state).toBe('expired')
    expect(lic.usable(T0 + 8 * DAY)).toBe(false)
  })

  it('xoá file chính hoặc chỉnh lùi đồng hồ không được dùng thử lại', () => {
    lic.startTrial('Lan', '0900', T0)
    lic.status(T0 + 8 * DAY)
    expect(lic.status(T0 + 1 * DAY).state).toBe('expired')
    fs.rmSync(path.join(dir, 'license.json'))
    expect(lic.status(T0 + 8 * DAY).state).toBe('expired')
    expect(lic.startTrial('Lan', '0900', T0 + 9 * DAY).state).toBe('expired')
  })

  it('nhập key thì dùng được, key vĩnh viễn không hết hạn', () => {
    lic.startTrial('Lan', '0900', T0)
    expect(lic.activate('RB1.sai.key', T0 + 10 * DAY).ok).toBe(false)
    const key = signKey({ n: 'Studio Lan', m: CODE, e: 0, i: T0 }, PRIV)
    const r = lic.activate(key, T0 + 10 * DAY)
    expect(r.ok).toBe(true)
    expect(r.status).toMatchObject({ state: 'licensed', licensedTo: 'Studio Lan' })
    expect(lic.usable(T0 + 5000 * DAY)).toBe(true)
  })
})

describe('đăng nhập email trên máy đã nhập key', () => {
  const answer = (key: string, manager = false): void => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ key, token: 'tk', account: { email: 'ron@x.vn', manager } })))
  }
  afterEach(() => vi.unstubAllGlobals())
  const far = Date.now() + 30 * DAY

  it('key vĩnh viễn không bị key dùng thử thay mất; key bản quyền của tài khoản thì được dùng', async () => {
    lic.activate(signKey({ n: 'Ron', m: '*', e: 0, i: 0 }, PRIV))
    answer(signKey({ n: 'Ron', m: CODE, e: far, i: 0, t: 1, a: 'ron@x.vn' }, PRIV), true)
    expect(await lic.verifyCode({ email: 'ron@x.vn', code: '1' })).toMatchObject({ state: 'licensed', email: 'ron@x.vn', manager: true })
    expect(await lic.refresh()).toMatchObject({ state: 'licensed', manager: true })
    answer(signKey({ n: 'Tài khoản', m: CODE, e: far, i: 0, a: 'ron@x.vn' }, PRIV))
    expect(await lic.refresh()).toMatchObject({ state: 'licensed', licensedTo: 'Tài khoản', manager: false })
    // Key của tài khoản thì luôn theo máy chủ, để thu hồi còn có tác dụng.
    answer(signKey({ n: 'Ron', m: CODE, e: far, i: 0, t: 1, a: 'ron@x.vn' }, PRIV))
    expect((await lic.refresh()).state).toBe('trial')
  })
})
