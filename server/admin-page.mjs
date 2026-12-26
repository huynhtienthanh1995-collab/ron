// Trang quản lý khách (một file HTML, gọi API bằng mật khẩu quản lý).
import { boothsCss, boothsJs } from './admin-booths.mjs'
import { bulkCss, bulkJs } from './admin-bulk.mjs'
import { companiesCss, companiesJs } from './admin-companies.mjs'
import { aiJs } from './admin-ai.mjs'
import { editorCss, editorJs } from './admin-editor.mjs'
import { liveCss, liveJs } from './admin-live.mjs'
import { statsCss, statsJs } from './admin-stats.mjs'
import { webCss, webJs } from './admin-web.mjs'

/** `company`: trang /cong-ty cho người quản trị của công ty mua, cùng giao diện nhưng chỉ có các mục họ được dùng. Quyền do máy chủ kiểm tra. */
export const adminPage = (company = false, nonce = '') => `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>RonBooth · ${company ? 'Quản lý booth' : 'Quản lý khách'}</title>
<style>
:root{--bg:#111114;--panel:#1b1b20;--line:#2c2c33;--muted:#9a9aa5;--acc:#f25500}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:#eee;font:15px/1.45 -apple-system,Segoe UI,Roboto,sans-serif}
header{display:flex;align-items:center;gap:16px;padding:16px 24px;border-bottom:1px solid var(--line)}
header b{color:var(--acc);letter-spacing:.3em;font-size:13px}header h1{font-size:18px;margin:0;flex:1}
main{padding:20px 24px}input,select,button{font:inherit;color:#eee;background:#0d0d10;border:1px solid var(--line);border-radius:8px;padding:7px 10px}
button{background:#26262d;cursor:pointer}button.pri{background:var(--acc);border-color:var(--acc);font-weight:600}button:hover{filter:brightness(1.2)}
.login{max-width:340px;margin:12vh auto;display:flex;flex-direction:column;gap:12px;background:var(--panel);padding:28px;border-radius:16px}
.stats{display:flex;gap:12px;margin-bottom:16px;flex-wrap:wrap}.stat{background:var(--panel);border-radius:12px;padding:12px 16px;min-width:130px}.stat span{display:block;color:var(--muted);font-size:12px}.stat b{font-size:22px}
table{width:100%;border-collapse:collapse;background:var(--panel);border-radius:12px;overflow:hidden}
th,td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{color:var(--muted);font-weight:500;font-size:13px}
.tag{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600}.trial{background:#3a2a10;color:#ffb347}.lic{background:#103a22;color:#5fe39a}.exp{background:#3a1414;color:#ff8a8a}.off{background:#333;color:#aaa}
.small{color:var(--muted);font-size:12px}.acts{display:flex;flex-wrap:wrap;gap:6px}.acts button{padding:4px 9px;font-size:13px}
code{font-size:12px}
.ask{background:var(--panel);color:#eee;border:1px solid var(--line);border-radius:14px;padding:20px;width:min(380px,90vw)}.ask::backdrop{background:rgba(0,0,0,.6)}.ask form,.ask label{display:flex;flex-direction:column;gap:12px}
${boothsCss}${editorCss}${liveCss}${statsCss}${webCss}${bulkCss}${companiesCss}</style></head><body>
<div id="app"></div>
<script nonce="${nonce}">
const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d }
// Tên, email, tên máy in... do máy khách gửi lên: luôn đổi ký tự HTML trước khi đưa vào trang.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const fmt = (t) => t ? new Date(t).toLocaleDateString('vi-VN') : ''
const COMPANY = ${company}, PW_KEY = COMPANY ? 'cty' : 'pw'
let pw = sessionStorage.getItem(PW_KEY) || ''
const auth = () => (COMPANY ? 'Company ' : 'Bearer ') + pw
/** Hỏi một câu có nhiều lựa chọn [giá trị, chữ]. Bấm Esc thì trả về ''. */
function askChoice(text, list) {
  return new Promise((done) => {
    const d = $('<dialog class="ask"><form method="dialog"><div>' + esc(text) + '</div><div class="acts">' + list.map(([v, l]) => '<button value="' + esc(v) + '">' + esc(l) + '</button>').join('') + '</div></form></dialog>').firstChild
    d.onclose = () => { d.remove(); done(d.returnValue) }
    document.body.append(d)
    d.showModal()
  })
}
/** Trang đang mở trong app RonBooth của máy chính: app tự gắn phiên đăng nhập, không cần mật khẩu. */
let viaApp = false
/** Hỏi một dòng chữ (app RonBooth không có hộp prompt của trình duyệt). Bấm Huỷ thì trả về null. */
function askText(title, value) {
  return new Promise((done) => {
    const d = $('<dialog class="ask"><form method="dialog"><label>' + esc(title) + '<input value="' + esc(value) + '"></label><div class="acts"><button class="pri" value="ok">Đồng ý</button><button value="" formnovalidate>Huỷ</button></div></form></dialog>').firstChild
    d.onclose = () => { d.remove(); done(d.returnValue === 'ok' ? d.querySelector('input').value : null) }
    document.body.append(d)
    d.showModal()
    d.querySelector('input').select()
  })
}
async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', authorization: auth() }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json()
  if (j.must) { companyPassword(true); throw new Error('must') }
  if (r.status === 429) { stopBooths(); login(j.error); throw new Error('429') }
  if (r.status === 401) { sessionStorage.removeItem(PW_KEY); pw = ''; login(COMPANY ? j.error : 'Sai mật khẩu'); throw new Error('401') }
  if (!r.ok) { alert(j.error); throw new Error(j.error) }
  return j
}
async function setup() {
  const app = document.getElementById('app')
  app.innerHTML = '<form class="login"><b style="color:var(--acc);letter-spacing:.3em;font-size:13px">RONBOOTH</b><h2 style="margin:0">Tạo mật khẩu quản lý</h2><div class="small">Lần đầu mở trang này: đặt mật khẩu để vào trang quản lý khách (ít nhất 8 ký tự).</div><input type="password" placeholder="Mật khẩu mới" autofocus><input type="password" placeholder="Nhập lại mật khẩu"><button class="pri">Lưu mật khẩu</button><div class="small err" style="color:#ff8a8a"></div></form>'
  app.querySelector('form').onsubmit = async (e) => {
    e.preventDefault()
    const [a, b] = [...app.querySelectorAll('input')].map(i => i.value)
    const err = app.querySelector('.err')
    if (a !== b) return err.textContent = 'Hai lần nhập không giống nhau.'
    const r = await fetch('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: a }) })
    const j = await r.json()
    if (!r.ok) return err.textContent = j.error
    pw = a; sessionStorage.setItem('pw', pw); load()
  }
}
async function settings() {
  const s = await call('GET', '/api/admin/settings')
  const box = $('<div style="background:var(--panel);border-radius:12px;padding:16px;margin-bottom:16px;display:flex;flex-direction:column;gap:10px;max-width:640px"><b>Gmail gửi mã cho khách</b>'
    + '<div class="small">' + (s.smtpSet ? 'Đang gửi bằng <b>' + esc(s.smtpUser) + '</b>. Nhập lại bên dưới nếu muốn đổi.' : '<span style="color:#ffb347">Chưa cài: khách chưa nhận được mã.</span>') + ' Mật khẩu ứng dụng (16 ký tự) tạo ở <a href="https://myaccount.google.com/apppasswords" target="_blank" style="color:var(--acc)">myaccount.google.com/apppasswords</a>, tài khoản phải bật xác minh 2 bước.</div>'
    + '<input id="su" placeholder="Địa chỉ Gmail" value="' + esc(s.smtpUser) + '"><input id="sp" type="password" placeholder="Mật khẩu ứng dụng 16 ký tự"><div><button class="pri" id="ss">Lưu và gửi thư thử</button> <span class="small" id="sm"></span></div></div>').firstChild
  box.querySelector('#ss').onclick = async () => {
    box.querySelector('#sm').textContent = 'Đang gửi thử…'
    try { await call('POST', '/api/admin/smtp', { user: box.querySelector('#su').value, pass: box.querySelector('#sp').value }); box.querySelector('#sm').textContent = 'Đã lưu. Kiểm tra hộp thư để thấy thư thử.' } catch { box.querySelector('#sm').textContent = '' }
  }
  const g = $('<div style="background:var(--panel);border-radius:12px;padding:16px;margin-bottom:16px;display:flex;flex-direction:column;gap:10px;max-width:640px"><b>Tên miền trang ảnh của khách</b>'
    + '<div class="small">Mã QR của khách mở tên miền này thay cho địa chỉ máy chủ. Cần trỏ tên miền phụ và cài reverse proxy trên NAS trước. Mã QR đã phát vẫn dùng được. Để trống là dùng địa chỉ máy chủ.</div>'
    + '<input id="gu" placeholder="anh.tenmien.vn" value="' + esc(s.guestUrl) + '"><div><button class="pri" id="gs">Kiểm tra và lưu</button> <span class="small" id="gm"></span></div></div>').firstChild
  g.querySelector('#gs').onclick = async () => {
    const say = (t) => { g.querySelector('#gm').textContent = t }
    const url = g.querySelector('#gu').value
    say('Đang kiểm tra…')
    try {
      let r = await call('POST', '/api/admin/guest-url', { url })
      if (!r.ok) {
        if (!confirm('NAS chưa mở được tên miền này. Nếu lưu mà tên miền chưa chạy thì khách sẽ không xem được ảnh. Hãy thử mở bằng điện thoại dùng 4G trước. Vẫn lưu?')) return say('Chưa lưu.')
        r = await call('POST', '/api/admin/guest-url', { url, force: true })
      }
      g.querySelector('#gu').value = r.guestUrl
      say(r.guestUrl ? 'Đã lưu. Lượt chụp tiếp theo dùng tên miền này.' : 'Đã lưu. Đang dùng địa chỉ máy chủ.')
    } catch { say('Chưa lưu.') }
  }
  const a = await call('GET', '/api/admin/ai')
  const usd = (n) => '$' + (n * a.price).toFixed(2)
  const k = $('<div style="background:var(--panel);border-radius:12px;padding:16px;margin-bottom:16px;display:flex;flex-direction:column;gap:10px;max-width:640px"><b>Chụp AI hoá trang</b>'
    + '<div class="small">' + (a.keySet ? 'Đã có khoá AI. ' : '<span style="color:#ffb347">Chưa có khoá AI nên booth chưa chụp AI được.</span> ') + 'Hôm nay đã tạo <b>' + a.today + '</b> ảnh, tháng này <b>' + a.month + '</b> ảnh, khoảng ' + usd(a.month) + ' (ước tính, xem số tiền thật ở Google). Chỉ máy được đánh dấu bên dưới mới dùng được.</div>'
    + '<div class="small">Tạo khoá trả phí ở <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener" style="color:var(--acc)">aistudio.google.com/apikey</a>. Khoá miễn phí thì Google được dùng ảnh khách để cải thiện sản phẩm, đừng dùng cho sự kiện.</div>'
    + '<input id="ak" type="password" autocomplete="off" placeholder="' + (a.keySet ? 'Khoá mới (để trống là giữ khoá cũ)' : 'Khoá AI của Google') + '"><label class="small">Tối đa mỗi ngày, tính chung mọi booth <input id="ad" type="number" min="1" max="5000" value="' + a.daily + '" style="width:100px"> ảnh</label><div class="acts"><button class="pri" id="as">Lưu</button>' + (a.keySet ? '<button id="ao">Bỏ khoá</button>' : '') + ' <span class="small" id="am"></span></div>'
    + '<b style="font-size:14px">Máy được chụp AI (' + a.machines.filter(m => m.on).length + ')</b><div class="small">Máy mới luôn tắt. Đánh dấu là bật ngay, bỏ dấu là tắt ngay.</div><div style="max-height:320px;overflow:auto;display:flex;flex-direction:column;gap:8px">'
    + (a.machines.map((m, i) => '<label style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-ai="' + i + '"' + (m.on ? ' checked' : '') + ' style="width:auto"><span>' + (m.name ? '<b>' + esc(m.name) + '</b> ' : '') + '<code>' + esc(m.machine) + '</code><br><span class="small">' + esc(m.email) + ' · dùng lần cuối ' + fmt(m.lastSeen) + '</span></span></label>').join('') || '<div class="small">Chưa có máy nào đăng nhập.</div>')
    + '</div></div>').firstChild
  k.querySelectorAll('[data-ai]').forEach(x => x.onchange = async () => {
    const m = a.machines[Number(x.dataset.ai)]
    x.disabled = true
    try { await call('POST', '/api/admin/update', { email: m.email, machine: m.machine, ai: x.checked }) } catch { x.checked = !x.checked; x.disabled = false; return }
    load()
  })
  const saveAi = async (body) => {
    try { await call('POST', '/api/admin/ai', body) } catch { return }
    load()
  }
  k.querySelector('#as').onclick = () => saveAi({ key: k.querySelector('#ak').value, daily: Number(k.querySelector('#ad').value) })
  if (a.keySet) k.querySelector('#ao').onclick = () => { if (confirm('Bỏ khoá AI? Mọi máy sẽ thôi chụp AI được.')) saveAi({ off: true }) }
  const all = document.createElement('div')
  all.append(box, g, k, castCard(a.keySet))
  return all
}
function login(err) {
  if (COMPANY) return companyLogin(err || '')
  const app = document.getElementById('app')
  if (viaApp) { app.innerHTML = '<div class="login"><h2 style="margin:0">Không mở được trang quản lý</h2><div>Máy này không còn là máy chính, hoặc phiên đăng nhập đã đổi. Mở trang quản lý bằng trình duyệt để đặt lại.</div></div>'; return }
  app.innerHTML = '<form class="login"><b style="color:var(--acc);letter-spacing:.3em;font-size:13px">RONBOOTH</b><h2 style="margin:0">Quản lý khách</h2><input type="password" placeholder="Mật khẩu quản lý" autofocus><button class="pri">Vào</button><div class="small" style="color:#ff8a8a">' + esc(err) + '</div></form>'
  app.querySelector('form').onsubmit = (e) => { e.preventDefault(); pw = app.querySelector('input').value; sessionStorage.setItem('pw', pw); open_() }
}
function state(c, now) {
  if (c.disabled) return ['off', 'Đã khoá']
  if (c.licenseEnd === 0) return ['lic', 'Vĩnh viễn']
  if (c.licenseEnd) return c.licenseEnd > now ? ['lic', 'Bản quyền đến ' + fmt(c.licenseEnd)] : ['exp', 'Hết hạn ' + fmt(c.licenseEnd)]
  return c.trialEnd > now ? ['trial', 'Dùng thử đến ' + fmt(c.trialEnd)] : ['exp', 'Hết dùng thử ' + fmt(c.trialEnd)]
}
async function act(email, body) { await call('POST', '/api/admin/update', { email, ...body }); load() }
function head(tab) {
  const h = $('<header><b>RONBOOTH</b><h1>' + ({ booths: 'Booth từ xa', live: 'Hình trực tiếp', stats: 'Tổng quan sự kiện', web: 'Ảnh trên web', bulk: 'Đặt nhiều booth', companies: 'Công ty mua' }[tab] || (COMPANY ? 'Công ty' : 'Quản lý khách')) + '</h1>' + (tab || COMPANY ? '' : '<input id="q" placeholder="Tìm email, tên, số điện thoại">') + '<button data-out>Thoát</button></header><nav class="tabs"><button data-t1>' + (COMPANY ? 'Công ty' : 'Khách') + '</button>' + (COMPANY ? '' : '<button data-t7>Công ty mua</button>') + '<button data-t2>Booth từ xa</button><button data-t6>Đặt nhiều booth</button><button data-t3>Hình trực tiếp</button><button data-t4>Tổng quan sự kiện</button><button data-t5>Ảnh trên web</button></nav>')
  if (viaApp) h.querySelector('[data-out]').remove()
  else h.querySelector('[data-out]').onclick = async () => {
    if (COMPANY) await fetch('/api/company/logout', { method: 'POST', headers: { authorization: auth() } }).catch(() => {})
    sessionStorage.removeItem(PW_KEY); location.reload()
  }
  h.querySelector('[data-t1]').onclick = () => go('')
  h.querySelector('[data-t2]').onclick = () => go('booths')
  h.querySelector('[data-t3]').onclick = () => go('live')
  h.querySelector('[data-t4]').onclick = () => go('stats')
  h.querySelector('[data-t5]').onclick = () => go('web')
  h.querySelector('[data-t6]').onclick = () => go('bulk')
  if (!COMPANY) h.querySelector('[data-t7]').onclick = () => go('companies')
  lowDisk(h.querySelector('nav'))
  h.querySelector({ booths: '[data-t2]', live: '[data-t3]', stats: '[data-t4]', web: '[data-t5]', bulk: '[data-t6]', companies: '[data-t7]' }[tab] || '[data-t1]').className = 'on'
  return h
}
function go(tab) { history.replaceState(null, '', location.pathname + (tab ? '#' + tab : '')); open_() }
function open_() { stopBooths(); if (location.hash === '#booths') loadBooths(); else if (location.hash === '#live') loadLive(); else if (location.hash === '#stats') loadStats(); else if (location.hash === '#web') loadWeb(); else if (location.hash === '#bulk') loadBulk(); else if (COMPANY) loadMyCompany().catch(() => {}); else if (location.hash === '#companies') loadCompanies(); else load().catch(() => {}) }
${boothsJs}
${editorJs}
${liveJs}
${statsJs}
${webJs}
${bulkJs}
${companiesJs}
${aiJs}
async function load() {
  const { customers, now } = await call('GET', '/api/admin/customers')
  const n = (f) => customers.filter(c => !c.org).filter(f).length
  const app = document.getElementById('app')
  app.innerHTML = ''
  app.append(...head('').childNodes)
  const main = document.createElement('main'); app.append(main)
  if (!viaApp) main.append(await settings())
  main.append($('<div class="stats">' + [['Tổng khách', customers.length], ['Đang dùng thử', n(c => !c.disabled && c.licenseEnd == null && c.trialEnd > now)], ['Đã mua', n(c => c.licenseEnd === 0 || c.licenseEnd > now)], ['Hết hạn', n(c => state(c, now)[0] === 'exp')]].map(([l, v]) => '<div class="stat"><span>' + l + '</span><b>' + v + '</b></div>').join('') + '</div>'))
  const t = $('<table><thead><tr><th>Khách</th><th>Trạng thái</th><th>Máy</th><th>Thao tác</th></tr></thead><tbody></tbody></table>').firstChild
  main.append(t)
  const render = (q) => {
    const tb = t.querySelector('tbody'); tb.innerHTML = ''
    for (const c of customers.filter(c => !q || [c.email, c.name, c.phone].join(' ').toLowerCase().includes(q))) {
      const [cls, label] = state(c, now)
      const tr = document.createElement('tr')
      tr.innerHTML = '<td><b>' + esc(c.name) + '</b><br>' + esc(c.email) + '<br><span class="small">' + esc(c.phone) + ' · đăng ký ' + fmt(c.createdAt) + '</span>' + (c.company ? '<br><span class="tag lic">Máy của công ty</span>' : '') + (c.org ? '<br><span class="tag trial">' + esc(c.orgName) + '</span>' : '') + '</td>'
        + '<td>' + (c.org ? '<span class="small">' + (c.disabled ? 'Đã khoá riêng tài khoản này. ' : '') + 'Theo công ty mua</span>' : '<span class="tag ' + cls + '">' + label + '</span>') + '</td>'
        + '<td class="small">' + c.machines.map(m => '<div>' + (m.name ? '<b>' + esc(m.name) + '</b> ' : '') + '<code>' + esc(m.code) + '</code> · ' + fmt(m.lastSeen) + ' <a href="#" data-rm="' + esc(m.code) + '" style="color:#ff8a8a">gỡ</a>' + (viaApp || c.org ? (m.manager ? ' · <b>máy chính</b>' : '') : ' · <a href="#" data-mg="' + esc(m.code) + '" data-on="' + (m.manager ? 1 : '') + '" style="color:var(--acc)">' + (m.manager ? 'máy chính (bỏ)' : 'đặt làm máy chính') + '</a>') + '</div>').join('') + (c.org ? '' : 'Tối đa ' + (c.maxMachines || 1) + ' máy') + '</td>'
        + '<td><div class="acts">' + (c.org ? '<button data-co>Mở công ty mua</button>' : '<button data-d="30">+1 tháng</button><button data-d="90">+3 tháng</button><button data-d="365">+1 năm</button><button data-p>Vĩnh viễn</button><button data-t>+7 ngày thử</button><button data-m>Số máy</button><button data-r>Thu hồi</button>') + '<button data-x>' + (c.disabled ? 'Mở khoá' : 'Khoá') + '</button>' + (viaApp || c.org ? '' : '<button data-c>' + (c.company ? 'Bỏ dấu máy công ty' : 'Máy của công ty') + '</button>') + '</div></td>'
      const co = tr.querySelector('[data-c]')
      if (co) co.onclick = () => confirm(c.company ? 'Bỏ dấu máy của công ty? Các mục hỗ trợ từ xa do máy chính bật trên booth của tài khoản này sẽ tự tắt.' : 'Đánh dấu ' + c.email + ' là máy của công ty? Máy chính sẽ bật được hỗ trợ từ xa, xem ảnh và xem hình trực tiếp trên mọi booth của tài khoản này mà không cần nhập PIN tại booth. Chỉ đánh dấu tài khoản của công ty bạn.') && act(c.email, { company: !c.company })
      tr.querySelectorAll('[data-d]').forEach(b => b.onclick = () => act(c.email, { licenseDays: Number(b.dataset.d) }))
      if (c.org) tr.querySelector('[data-co]').onclick = () => go('companies')
      else {
      tr.querySelector('[data-p]').onclick = () => act(c.email, { permanent: true })
      tr.querySelector('[data-t]').onclick = () => act(c.email, { trialDays: 7 })
      tr.querySelector('[data-r]').onclick = () => confirm('Thu hồi bản quyền, quay về dùng thử?') && act(c.email, { revoke: true })
      tr.querySelector('[data-m]').onclick = async () => { const v = await askText('Số máy tối đa cho tài khoản này', c.maxMachines || 1); if (v) act(c.email, { maxMachines: Number(v) }) }
      }
      tr.querySelector('[data-x]').onclick = () => act(c.email, { disabled: !c.disabled })
      tr.querySelectorAll('[data-rm]').forEach(a => a.onclick = (e) => { e.preventDefault(); confirm('Gỡ máy ' + a.dataset.rm + '?') && act(c.email, { removeMachine: a.dataset.rm }) })
      tr.querySelectorAll('[data-mg]').forEach(a => a.onclick = (e) => {
        e.preventDefault()
        const on = !a.dataset.on
        if (confirm(on ? 'Đặt ' + a.dataset.mg + ' (' + c.email + ') làm máy chính? Ai vào được Admin trên máy đó sẽ quản lý được mọi khách, mọi booth và xem ảnh của booth cho phép, không cần mật khẩu.' : 'Bỏ quyền máy chính của ' + a.dataset.mg + '?')) act(c.email, { machine: a.dataset.mg, manager: on })
      })
      tb.append(tr)
    }
    if (!tb.children.length) tb.innerHTML = '<tr><td colspan="4" class="small">Chưa có khách nào.</td></tr>'
  }
  render('')
  app.querySelector('#q').oninput = (e) => render(e.target.value.toLowerCase())
}
if (COMPANY) { if (pw) open_(); else login() }
else fetch('/api/setup').then(r => r.json()).then(j => { viaApp = j.viaApp === true; return j.needsPassword ? setup() : pw || viaApp ? open_() : login() })
</script></body></html>`
