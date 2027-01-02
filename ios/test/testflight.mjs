// Hỏi App Store Connect trước khi tải app lên: đăng ký mã gói nếu chưa có, và báo rõ khi app chưa được tạo.
// Dùng: ASC_KEY_ID=… ASC_ISSUER_ID=… ASC_KEY=… node ios/test/testflight.mjs kiem
import crypto from 'node:crypto'

const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss, ASC_KEY: key } = process.env
const BUNDLE = 'com.ronentertainment.mayanh'

const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url')
function token() {
  const now = Math.floor(Date.now() / 1000)
  const head = `${b64({ alg: 'ES256', kid, typ: 'JWT' })}.${b64({ iss, iat: now, exp: now + 600, aud: 'appstoreconnect-v1' })}`
  return `${head}.${crypto.sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
}

async function call(method, path, body) {
  const r = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { authorization: `Bearer ${token()}`, ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body)
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${method} ${path.split('?')[0]}: ${r.status} ${(j.errors ?? []).map((e) => e.detail ?? e.title).join('; ')}`)
  return j
}

async function kiem() {
  const ids = (await call('GET', `/v1/bundleIds?filter[identifier]=${BUNDLE}&limit=200`)).data
  if (!ids.some((x) => x.attributes.identifier === BUNDLE)) {
    await call('POST', '/v1/bundleIds', { data: { type: 'bundleIds', attributes: { identifier: BUNDLE, name: 'RonBooth May anh', platform: 'IOS' } } })
    console.log(`Đã đăng ký mã gói ${BUNDLE}.`)
  }
  const app = (await call('GET', `/v1/apps?filter[bundleId]=${BUNDLE}`)).data.find((x) => x.attributes.bundleId === BUNDLE)
  if (!app) throw new Error(`Chưa có app trong App Store Connect. Vào Apps > dấu + > New App, chọn mã gói ${BUNDLE}, rồi chạy lại.`)
  console.log(`App: ${app.attributes.name}`)
}

try {
  if (process.argv[2] !== 'kiem') throw new Error('Dùng: node ios/test/testflight.mjs kiem')
  await kiem()
} catch (e) {
  console.log(`::error::${e.message}`)
  process.exit(1)
}
