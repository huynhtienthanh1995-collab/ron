import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { createApp, listen } from '../server/app.mjs'
import { verifyKey } from '../src/main/license'

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519')
const PUB = publicKey.export({ type: 'spki', format: 'pem' }).toString()
const DAY = 86400000
let t = Date.UTC(2026, 11, 1)
const mails: { to: string; text: string }[] = []
let base = ''
let srv: { close(): void; address(): AddressInfo }

beforeAll(async () => {
  const app = createApp({
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'srv-')),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    makeMailer: () => async (to: string, _s: string, text: string) => void mails.push({ to, text }),
    now: () => t
  })
  srv = await listen(app, 0)
  base = `http://127.0.0.1:${srv.address().port}`
})
afterAll(() => srv.close())

const post = async (p: string, body: object, auth?: string): Promise<{ status: number; j: any }> => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: JSON.stringify(body) })
  return { status: r.status, j: await r.json() }
}
const lastCode = (): string => /(\d{6})/.exec(mails.at(-1)!.text)![1]

describe('máy chủ tài khoản', () => {
  let token = ''
  it('lần đầu đặt mật khẩu quản lý, cài Gmail gửi mã', async () => {
    expect((await (await fetch(base + '/api/setup')).json()).needsPassword).toBe(true)
    expect((await post('/api/setup', { password: 'ngan' })).status).toBe(400)
    expect((await post('/api/setup', { password: 'admin123' })).status).toBe(200)
    expect((await post('/api/setup', { password: 'khac12345' })).status).toBe(403)
    expect((await post('/api/admin/smtp', { user: 'ron@gmail.com', pass: 'abcd efgh ijkl mnop' }, 'sai')).status).toBe(401)
    expect((await post('/api/admin/smtp', { user: 'ron@gmail.com', pass: 'abcd efgh ijkl mnop' }, 'admin123')).status).toBe(200)
  })
  it('gửi mã qua email, xác nhận đúng mã thì được key dùng thử 7 ngày', async () => {
    expect((await post('/api/auth/request', { email: 'sai' })).status).toBe(400)
    expect((await post('/api/auth/request', { email: 'Lan@Gmail.com' })).status).toBe(200)
    expect(mails.at(-1)!.to).toBe('lan@gmail.com')
    expect((await post('/api/auth/request', { email: 'lan@gmail.com' })).status).toBe(429)
    expect((await post('/api/auth/verify', { email: 'lan@gmail.com', code: '000000', machineCode: 'AAAA-BBBB-CCCC' })).j.error).toBe('Mã không đúng.')
    const r = await post('/api/auth/verify', { email: 'lan@gmail.com', code: lastCode(), machineCode: 'AAAA-BBBB-CCCC', name: 'Studio Lan' })
    expect(r.status).toBe(200)
    token = r.j.token
    const v = verifyKey(r.j.key, 'AAAA-BBBB-CCCC', t, PUB)
    expect(v.ok && v.payload).toMatchObject({ t: 1, e: t + 7 * DAY, n: 'Studio Lan' })
  })

  it('một email chỉ một máy, dùng thử không reset', async () => {
    t += 60001
    await post('/api/auth/request', { email: 'lan@gmail.com' })
    const r = await post('/api/auth/verify', { email: 'lan@gmail.com', code: lastCode(), machineCode: 'DDDD-EEEE-FFFF' })
    expect(r.status).toBe(403)
  })

  it('quản lý gia hạn thì máy khách lấy được key bản quyền khi làm mới', async () => {
    expect((await post('/api/admin/update', { email: 'lan@gmail.com', licenseDays: 365 }, 'sai')).status).toBe(401)
    expect((await post('/api/admin/update', { email: 'lan@gmail.com', licenseDays: 365 }, 'admin123')).status).toBe(200)
    const r = await post('/api/license/refresh', { email: 'lan@gmail.com', token, machineCode: 'AAAA-BBBB-CCCC' })
    const v = verifyKey(r.j.key, 'AAAA-BBBB-CCCC', t, PUB)
    expect(v.ok && v.payload.t).toBeUndefined()
    expect(v.ok && v.payload.e).toBe(t + 365 * DAY)
    expect((await post('/api/license/refresh', { email: 'lan@gmail.com', token: 'x', machineCode: 'AAAA-BBBB-CCCC' })).status).toBe(401)
    await post('/api/admin/update', { email: 'lan@gmail.com', disabled: true }, 'admin123')
    expect((await post('/api/license/refresh', { email: 'lan@gmail.com', token, machineCode: 'AAAA-BBBB-CCCC' })).status).toBe(403)
  })
})

describe('phát hành bản cập nhật', () => {
  it('chỉ nhận bản có chữ ký đúng, app đọc được manifest', async () => {
    const zip = Buffer.from('PK fake zip')
    const m = { version: '9.9.9', platform: 'mac-arm64', file: 'RonBooth-9.9.9-mac-arm64.zip', sha256: crypto.createHash('sha256').update(zip).digest('hex'), size: zip.length, notes: 'mới', date: t }
    const body = Buffer.from(JSON.stringify(m))
    const send = (sig: Buffer): Promise<Response> =>
      fetch(base + '/api/release', { method: 'POST', headers: { 'x-manifest': body.toString('base64url'), 'x-signature': sig.toString('base64url') }, body: zip })
    const other = crypto.generateKeyPairSync('ed25519').privateKey
    expect((await send(crypto.sign(null, body, other))).status).toBe(401)
    expect((await send(crypto.sign(null, body, privateKey))).status).toBe(200)
    const latest = await (await fetch(base + '/api/update?platform=mac-arm64')).json()
    const { readManifest } = await import('../src/main/update-manifest')
    expect(readManifest(latest, PUB)).toMatchObject({ version: '9.9.9' })
    const dl = await fetch(base + '/updates/RonBooth-9.9.9-mac-arm64.zip')
    expect(Buffer.from(await dl.arrayBuffer()).toString()).toBe('PK fake zip')
    expect((await fetch(base + '/updates/..%2Fdb.json')).status).toBe(404)
  })
})

describe('so sánh phiên bản', () => {
  it('đúng thứ tự', async () => {
    const { compareVersions } = await import('../src/main/update-manifest')
    expect(compareVersions('0.1.10', '0.1.9')).toBeGreaterThan(0)
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0)
    expect(compareVersions('0.1.0', '1.0.0')).toBeLessThan(0)
  })
})
