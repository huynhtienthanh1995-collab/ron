// Việc với App Store Connect, cần ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY trong biến môi trường.
//   kiem: trước khi tải lên. Đăng ký mã gói nếu chưa có, báo rõ khi app chưa được tạo.
//   phat <số | cuoi>: sau khi tải lên, cuoi là bản mới nhất. Chờ Apple xử lý bản đó, đưa vào nhóm có link chung rồi gửi duyệt.
// Kho mã và nhật ký chạy ai cũng xem được: không in link cài, tên, email hay số điện thoại.
import crypto from 'node:crypto'
import fs from 'node:fs'

const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss, ASC_KEY: key } = process.env
const BUNDLE = 'com.ronentertainment.mayanh'
const GROUP = 'Nhân viên'
const LINK_KEY = 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA9FfIY7QRnsj6RXxSZJu4PmyURbw/2xGJOurDbIxtN3VlYtFgnm7nikOhvf/IMTaLRO3WoOcJBXtuTThOPMCYs5URNUT7KfM1n9udPirfPhgq5d4njrYFXJnWX0m9ftfiQ4KncmYTdRgkxhKWM5v+iKPkZ37Om+kH11MbcGxl2jtd3SyD7quIxfI7xQ3Is89neijTTdHWyxPozav6HLRHWql7SBIzxA+vACmTtIz3wUEVrVwJqSY6T3VJaljo+AWFJ6H266qxmbKviR8tg60+fGcc+6X/lLNf9+eeuueV3Nlw+rf8VjfvJnPR4djCkuCqeuMWIwkP0iLPKnGsF2BKUQIDAQAB'

const hide = (s) => s.replace(/\S+@\S+/g, '***')
const b64 = (x) => Buffer.from(JSON.stringify(x)).toString('base64url')
function token() {
  const now = Math.floor(Date.now() / 1000)
  const head = `${b64({ alg: 'ES256', kid: kid.trim(), typ: 'JWT' })}.${b64({ iss: iss.trim(), iat: now, exp: now + 600, aud: 'appstoreconnect-v1' })}`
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

const create = (type, attributes, links = {}) =>
  call('POST', `/v1/${type}`, { data: { type, attributes, relationships: Object.fromEntries(Object.entries(links).map(([k, [t, id]]) => [k, { data: { type: t, id } }])) } })

const find = async () => (await call('GET', `/v1/apps?filter[bundleId]=${BUNDLE}`)).data.find((x) => x.attributes.bundleId === BUNDLE)

async function kiem() {
  const ids = (await call('GET', `/v1/bundleIds?filter[identifier]=${BUNDLE}&limit=200`)).data
  if (!ids.some((x) => x.attributes.identifier === BUNDLE)) {
    await create('bundleIds', { identifier: BUNDLE, name: 'RonBooth May anh', platform: 'IOS' })
    console.log(`Đã đăng ký mã gói ${BUNDLE}.`)
  }
  if (!(await find())) throw new Error(`Chưa có app trong App Store Connect. Vào Apps, dấu +, New App, chọn mã gói ${BUNDLE}, rồi chạy lại.`)
  console.log('Khoá dùng được, app đã có.')
}

// Nhóm nội bộ nhận bản mới ngay, không chờ Apple duyệt: để chủ tài khoản thử trước khi nhân viên có.
async function noiBo(app) {
  const groups = (await call('GET', `/v1/apps/${app.id}/betaGroups?limit=200`)).data
  const group = groups.find((x) => x.attributes.isInternalGroup)
    ?? (await create('betaGroups', { name: 'Nội bộ', isInternalGroup: true, hasAccessToAllBuilds: true, feedbackEnabled: true }, { app: ['apps', app.id] })).data
  // Chủ tài khoản thêm nhân viên cần gấp vào Users and Access với quyền Marketing. Nhận lời mời xong mới vào nhóm được.
  const all = (await call('GET', '/v1/users?limit=200')).data.map((x) => x.attributes)
  const users = all.filter((x) => x.roles?.some((r) => r === 'ACCOUNT_HOLDER' || r === 'MARKETING'))
  console.log(`Nhóm nội bộ: App Store Connect có ${all.length} người: ${all.map((x) => x.roles?.join('+')).join(', ')}`)
  const key = (x) => x.toLowerCase()
  const inside = new Set((await call('GET', `/v1/betaGroups/${group.id}/betaTesters?limit=200`)).data.map((x) => key(x.attributes.email ?? '')))
  let added = 0
  for (const u of users.filter((x) => !inside.has(key(x.username)))) {
    const old = (await call('GET', `/v1/betaTesters?filter[email]=${encodeURIComponent(u.username)}&filter[apps]=${app.id}&limit=1`)).data[0]
    if (old) await call('POST', `/v1/betaGroups/${group.id}/relationships/betaTesters`, { data: [{ type: 'betaTesters', id: old.id }] })
    else await call('POST', '/v1/betaTesters', { data: { type: 'betaTesters', attributes: { email: u.username, firstName: u.firstName, lastName: u.lastName }, relationships: { betaGroups: { data: [{ type: 'betaGroups', id: group.id }] } } } })
    added++
  }
  const waiting = (await call('GET', '/v1/userInvitations?limit=200')).data.length
  const now = (await call('GET', `/v1/betaGroups/${group.id}/betaTesters?limit=200`)).data
  console.log(`Nhóm nội bộ: thêm ${added}, tổng ${now.length} người (${now.map((x) => x.attributes.state ?? '?').join(', ')}), ${waiting} người chưa nhận lời mời vào App Store Connect.`)
  console.log(`Nhóm nội bộ: nhận mọi bản ngay: ${group.attributes.hasAccessToAllBuilds}.`)
}

async function phat(number) {
  const app = await find()
  if (number === 'cuoi') number = (await call('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=1`)).data[0]?.attributes.version
  if (!number) throw new Error('Chưa có bản nào trên TestFlight.')
  let build
  for (let i = 0; i < 60; i++) {
    build = (await call('GET', `/v1/builds?filter[app]=${app.id}&filter[version]=${number}&limit=1`)).data[0]
    const state = build?.attributes.processingState
    if (state === 'VALID') break
    if (state === 'FAILED' || state === 'INVALID') throw new Error(`Apple không nhận bản ${number}: ${state}. Xem email của Apple.`)
    await new Promise((ok) => setTimeout(ok, 30_000))
  }
  if (build?.attributes.processingState !== 'VALID') throw new Error(`Apple chưa xử lý xong bản ${number} sau 30 phút. Chạy lại bước này sau.`)

  const { moi: whatsNew } = JSON.parse(fs.readFileSync(new URL('../phat-hanh.json', import.meta.url), 'utf8'))
  const notes = (await call('GET', `/v1/builds/${build.id}/betaBuildLocalizations`)).data
  for (const n of notes) await call('PATCH', `/v1/betaBuildLocalizations/${n.id}`, { data: { type: 'betaBuildLocalizations', id: n.id, attributes: { whatsNew } } })
  if (!notes.length) await create('betaBuildLocalizations', { locale: 'vi', whatsNew }, { build: ['builds', build.id] })

  await noiBo(app).catch((e) => console.log(`::warning::Nhóm nội bộ: ${hide(e.message)}`))

  // Thông tin cho người duyệt của Apple do chủ tài khoản tự điền ở mục Test Information.
  const review = (await call('GET', `/v1/apps/${app.id}/betaAppReviewDetail`)).data
  let d = review?.attributes ?? {}
  const about = (await call('GET', `/v1/apps/${app.id}/betaAppLocalizations`)).data
  const need = { contactFirstName: 'tên', contactLastName: 'họ', contactPhone: 'số điện thoại', contactEmail: 'email liên hệ', demoAccountName: 'tài khoản thử', demoAccountPassword: 'mật khẩu thử' }
  // Điền nhầm ở trang bản App Store thì chép sang: cùng là thông tin cho người duyệt của Apple.
  if (review && !Object.keys(need).some((k) => d[k])) {
    const v = (await call('GET', `/v1/apps/${app.id}/appStoreVersions?limit=1`)).data[0]
    const same = v && (await call('GET', `/v1/appStoreVersions/${v.id}/appStoreReviewDetail`).catch(() => ({}))).data?.attributes
    console.log(`Thông tin duyệt ở trang bản App Store: ${same ? Object.keys(need).filter((k) => same[k]).length : 0}/6 mục.`)
    if (same && Object.keys(need).every((k) => same[k])) {
      const attributes = { ...Object.fromEntries(Object.keys(need).map((k) => [k, same[k]])), demoAccountRequired: true, ...(same.notes && { notes: same.notes }) }
      d = (await call('PATCH', `/v1/betaAppReviewDetails/${review.id}`, { data: { type: 'betaAppReviewDetails', id: review.id, attributes } })).data.attributes
    }
  }
  const lack = Object.entries(need).filter(([k]) => !d[k]).map(([, v]) => v)
  if (!about.some((x) => x.attributes.description)) lack.push('mô tả bản thử')
  if (!about.some((x) => x.attributes.feedbackEmail)) lack.push('email nhận góp ý')
  if (lack.length) throw new Error(`Bản ${number} đã lên. Chưa gửi duyệt được vì mục TestFlight, Test Information còn thiếu: ${lack.join(', ')}.`)

  const groups = (await call('GET', `/v1/apps/${app.id}/betaGroups?limit=200`)).data
  const group = groups.find((x) => x.attributes.name === GROUP && !x.attributes.isInternalGroup)
    ?? (await create('betaGroups', { name: GROUP, publicLinkEnabled: true, publicLinkLimitEnabled: true, publicLinkLimit: 200, feedbackEnabled: true }, { app: ['apps', app.id] })).data
  // Nhật ký ai cũng xem được nên link cài chỉ in ở dạng mã hoá, người giữ khoá riêng mới đọc được.
  const open = { key: Buffer.from(LINK_KEY, 'base64'), format: 'der', type: 'spki' }
  const link = group.attributes.publicLink
  console.log(`Link chung: ${!link ? 'chưa có' : `bật: ${group.attributes.publicLinkEnabled}, mã hoá: ${crypto.publicEncrypt({ key: crypto.createPublicKey(open), oaepHash: 'sha256' }, Buffer.from(link)).toString('base64')}`}`)
  for (const b of (await call('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=10`)).data) {
    const r = (await call('GET', `/v1/betaAppReviewSubmissions?filter[build]=${b.id}`)).data[0]
    console.log(`Bản ${b.attributes.version}: ${r?.attributes.betaReviewState ?? 'chưa gửi duyệt'}`)
  }
  await call('POST', `/v1/betaGroups/${group.id}/relationships/builds`, { data: [{ type: 'builds', id: build.id }] })
  const asked = (await call('GET', `/v1/betaAppReviewSubmissions?filter[build]=${build.id}`)).data[0]
  const sent = asked ?? (await create('betaAppReviewSubmissions', {}, { build: ['builds', build.id] }).catch((e) => {
    throw /already in beta review/.test(e.message) ? new Error(`Bản ${number} đã lên nhưng Apple còn duyệt bản trước, mỗi lần chỉ nhận một bản. Duyệt xong thì chạy lại bước này.`) : e
  })).data
  console.log(`Bản ${number} đã vào nhóm ${GROUP}. Apple: ${sent.attributes.betaReviewState}.`)
}

const [what, number] = process.argv.slice(2)
try {
  if (what === 'kiem') await kiem()
  else if (what === 'phat' && number) await phat(number)
  else throw new Error('Dùng: node ios/test/testflight.mjs kiem | phat <số | cuoi>')
} catch (e) {
  console.log(`::error::${hide(e.message)}`)
  process.exit(1)
}
