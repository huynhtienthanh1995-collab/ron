// Giao diện RonManager (/show): lịch show, phân công nhân sự, lợi nhuận, dùng được trên điện thoại lẫn máy tính, thêm vào màn hình chính như app.
// Mọi chữ người dùng nhập đều đưa vào bằng textContent, không ghép vào HTML.

const CSS = `:root{color-scheme:dark;--bg:#131211;--card:#1e1c1b;--deep:#0c0b0b;--line:#383432;--ink:#f6f3f0;--soft:#b3aca6;--acc:#ff6a1a;--on:#1a0d04;--bad:#ff9d8f;--ok:#7fd6a0;--cost:#8d7f76}
*{box-sizing:border-box;min-width:0}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-text-size-adjust:100%;overflow-x:clip}
button,input,select,textarea{font:inherit;color:inherit}
button{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 16px;border:1px solid var(--line);border-radius:10px;background:var(--card);cursor:pointer}
button:hover{border-color:var(--soft)}button:disabled{opacity:.5;cursor:default}
.pri{background:var(--acc);border-color:var(--acc);color:var(--on);font-weight:650}.bad{color:var(--bad)}.ok{color:var(--ok)}
input:not([type=checkbox]),select,textarea{width:100%;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:var(--deep)}
input[type=checkbox]{width:20px;height:20px;accent-color:var(--acc);flex:none;margin:0}
:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
h1{font-size:clamp(24px,4vw,34px);line-height:1.12;margin:0;text-wrap:balance}h2{font-size:20px;margin:0}p{margin:0}
.soft{color:var(--soft)}.small{font-size:14px}.num{font-variant-numeric:tabular-nums;white-space:nowrap}
header{display:flex;flex-wrap:wrap;align-items:center;gap:4px 20px;padding:calc(10px + env(safe-area-inset-top,0px)) max(16px,3vw) 10px;border-bottom:1px solid var(--line)}
header b{font-size:18px}header b i{font-style:normal;color:var(--acc)}
nav{display:flex;gap:4px;overflow-x:auto}nav button{flex:none}header button{border-color:transparent;background:none;padding:8px 12px;white-space:nowrap}
header button[aria-current]{background:var(--card);font-weight:650}header .out{margin-left:auto}
@media(max-width:760px){header nav{order:1;flex-basis:100%;margin-inline:-12px}}
main{max-width:1400px;margin:0 auto;padding:24px max(16px,3vw) 90px;display:grid;gap:20px;grid-template-columns:minmax(0,1fr)}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.grow{flex:1 1 220px}.row>select{flex:0 1 220px}
.month{display:flex;align-items:center;gap:6px}.month h1{min-width:7.6em;text-align:center}.month button{width:44px;padding:0;font-size:22px}
.cal{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));border:1px solid var(--line);border-radius:14px;overflow:hidden;background:var(--line);gap:1px}
.cal>span{background:var(--card);padding:8px 10px;font-size:14px;color:var(--soft)}
.day{background:var(--bg);min-height:112px;padding:6px;display:flex;flex-direction:column;gap:4px;align-items:stretch}.day.off{background:var(--deep)}
.day>button:first-child{align-self:flex-start;min-height:28px;min-width:28px;padding:0 6px;border:0;background:none;border-radius:99px;font-size:14px}.day.now>button:first-child{background:var(--acc);color:var(--on);font-weight:700}
.chip{display:block;width:100%;min-height:0;padding:4px 8px;border-radius:7px;text-align:left;font-size:13px;line-height:1.35;border:0;background:#33261d;overflow:hidden}
.chip b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chip span{display:block;color:var(--soft);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.face{display:inline-grid;place-items:center;flex:none;width:36px;height:36px;border-radius:50%;object-fit:cover;background:#33261d;color:var(--ink);font-weight:650;font-size:15px;vertical-align:middle;overflow:hidden}.face.s{width:20px;height:20px;font-size:11px}.face.l{width:64px;height:64px;font-size:26px}canvas.face,.face.xl{width:160px;height:160px;font-size:56px}
.item button.edit,.board button.edit,button.edit{min-height:0;padding:4px;border:0;background:none;border-radius:50%;line-height:0}.faces{display:flex;gap:3px;margin-top:3px}.chip .faces{overflow:visible}.withface{display:flex;gap:12px;align-items:center}.board .withface{gap:4px;flex-wrap:wrap}
.chip.paid{background:#1c4a30}.chip.paid span{color:#b9dcc6}.item.paid{background:#173524;border-color:#2f6b47}.key i.y{background:#33261d;box-shadow:inset 0 0 0 1px var(--soft)}.key i.p{background:#2f8a55}.count+.key{margin-bottom:12px}
.chip.giu{background:none;box-shadow:inset 0 0 0 1px var(--soft)}.chip.huy{opacity:.5;text-decoration:line-through}
.board{overflow-x:auto;border:1px solid var(--line);border-radius:14px}.board table{min-width:1000px;table-layout:fixed;border-collapse:separate;border-spacing:0}.board th,.board td{text-align:left;vertical-align:top;padding:6px;border:0;border-bottom:1px solid var(--line);border-right:1px solid var(--line)}
.board th:first-child{width:112px;position:sticky;left:0;z-index:1;background:var(--card);padding:8px 10px;color:var(--ink);font-size:15px;overflow-wrap:anywhere}.board thead th{background:var(--card)}.board thead .now{color:var(--acc);font-weight:700}.board .chip+.chip{margin-top:4px}.chip.clash{box-shadow:inset 0 0 0 2px var(--bad)}
.board tr>:last-child{border-right:0}.board tbody tr:last-child>*{border-bottom:0}@media(max-width:560px){.board th:first-child{width:84px}.board table{min-width:900px}}
.job strong{font-size:17px}.job>span>span{display:block}.job a{color:var(--acc)}summary{min-height:44px;display:flex;align-items:center;cursor:pointer;color:var(--soft)}
.agenda{display:none}
@media(max-width:860px){.cal{display:none}.agenda{display:grid;gap:18px}}
.agenda.all{display:grid;gap:18px}
.agenda h2{font-size:16px;margin-bottom:8px}.agenda section{display:grid}
.item{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;width:100%;text-align:left;justify-content:flex-start;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--card);margin-bottom:8px}
.item>span:first-child{flex:1 1 230px;overflow-wrap:anywhere}.item strong{display:block;line-height:1.3}.item .num{margin-left:auto;text-align:right}
.item.huy{opacity:.55}.tag{display:inline-block;font-size:13px;padding:1px 8px;border-radius:99px;border:1px solid currentColor;margin-left:6px;font-weight:400;white-space:nowrap}
.warn{border:1px solid #7a4a2c;background:#2a1a10;border-radius:12px;padding:12px 14px;display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center}.warn p{flex:1 1 260px}
.big{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.big div{background:var(--card);padding:16px 18px}.big strong{display:block;font-size:clamp(20px,2.6vw,32px);line-height:1.2}
@media(max-width:760px){.big{grid-template-columns:repeat(2,minmax(0,1fr))}.big div{padding:12px 14px}}
.meter{height:10px;border-radius:9px;background:var(--deep);overflow:hidden}.meter i{display:block;height:100%;background:var(--acc)}
.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:28px;align-items:start}@media(max-width:860px){.two{grid-template-columns:minmax(0,1fr)}}
.panel{display:grid;gap:12px}
.year{display:grid;gap:4px}.year button{display:grid;grid-template-columns:4.6em minmax(0,1fr) 7.6em 7.6em;gap:12px;width:100%;border-color:transparent;background:none;text-align:right;padding:6px 10px}.year button[aria-pressed=true]{background:var(--card);border-color:var(--line)}
.year button>:first-child{text-align:left;white-space:nowrap;display:grid;line-height:1.3}.year button{align-items:center}.count{margin-bottom:12px}.count strong{font-size:20px}.track{height:18px;display:flex;border-radius:4px;overflow:hidden}.track i{display:block;height:100%;background:var(--acc)}.track i.c{background:var(--cost)}
.key{display:flex;flex-wrap:wrap;gap:4px 18px;font-size:14px;color:var(--soft)}.key i{display:inline-block;width:12px;height:12px;border-radius:3px;background:var(--acc);margin-right:6px}.key i.c{background:var(--cost)}
@media(max-width:560px){.year button{grid-template-columns:5em minmax(0,1fr) 6em;font-size:14px;padding:6px 4px}.rev{display:none}}
table{width:100%;border-collapse:collapse}th{font-weight:400;color:var(--soft);font-size:14px;text-align:right}td{text-align:right;border-top:1px solid var(--line)}td,th{padding:8px 6px}td:first-child,th:first-child{text-align:left;overflow-wrap:anywhere}
.scroll{overflow-x:auto}
dialog{color:inherit;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px;width:min(680px,calc(100vw - 16px));max-height:calc(100dvh - 16px)}dialog::backdrop{background:rgba(0,0,0,.72)}
.form{display:grid;gap:14px}.form .g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.form .g3{grid-template-columns:2fr 1fr 1fr}@media(max-width:560px){.form .g3{grid-template-columns:1fr 1fr}.form .g3>:first-child{grid-column:1/-1}}
label.f{display:grid;gap:5px;font-weight:600;font-size:15px;align-content:start}.f input,.f select,.f textarea{font-weight:400}
fieldset{border:0;padding:0;margin:0;display:grid;gap:8px}legend{font-weight:600;font-size:15px;padding:0;margin-bottom:6px}
.ln{display:grid;grid-template-columns:minmax(0,1fr) 9.5em 44px;gap:8px}.ln button{padding:0}@media(max-width:420px){.ln{grid-template-columns:minmax(0,1fr) 7.6em 44px}}
.sum{display:flex;flex-wrap:wrap;gap:4px 22px;padding:12px 14px;border-radius:10px;background:var(--deep)}
.foot{position:sticky;bottom:-20px;background:var(--card);padding:12px 0 4px;margin-bottom:-4px}
.copy{font:15px/1.6 system-ui,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--deep);border-radius:10px;padding:12px 14px;max-height:45dvh;overflow:auto;margin:0;user-select:all}
.login{max-width:380px;margin:0 auto;padding:14vh 20px 40px;display:grid;gap:16px}.check{display:flex;gap:10px;align-items:center;min-height:36px;cursor:pointer}
.demo{background:#3a2412;padding:8px max(16px,3vw);font-size:14px}
#toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:3;max-width:calc(100vw - 32px);padding:8px 16px;border-radius:10px;background:var(--ink);color:var(--bg);font-weight:600;display:flex;gap:12px;align-items:center}#toast button{min-height:36px;background:none;border-color:currentColor;color:inherit}`

const body = `<div id="app"></div><div id="toast" role="status" hidden></div>`
export const showsPage = (nonce) => `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#131211">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="RonManager">
<link rel="manifest" href="/show/app.json"><link rel="apple-touch-icon" href="/show/icon.png"><link rel="icon" href="/show/icon.png">
<title>RonManager</title><style>${CSS}</style></head><body>${body}
<script nonce="${nonce}">(${client})()</script></body></html>`

/** Bản dùng thử: chạy trọn trong trình duyệt với số liệu mẫu, không gọi máy chủ. `boot` là mã JS trả về hàm call(). */
export const showsDemo = (boot, head) => `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${head}<style>${CSS}</style></head><body>${body}
<script>{const call=${boot};(${client})(call)}</script></body></html>`

/** Chạy trong trình duyệt. `demo` là hàm thay cho máy chủ ở bản dùng thử. */
function client(demo) {
  const TYPES = ['Chụp hình lấy liền Classic', 'Chụp hình lấy liền Compact', 'Chụp hình lấy liền Pro', 'Chụp hình lấy liền Gương', 'In hình lấy liền', 'Chụp hình quét mã', 'Booth 360', 'Video Guestbook', 'Chụp hình', 'Chụp hình sự kiện', 'Chụp hình team building', 'Quay phim', 'Quay phim sự kiện', 'Quay phim team building', 'Quay + chụp sự kiện', 'Quay + chụp team building', 'Livestream', 'Dựng video', 'Design', 'Cho thuê thiết bị', 'Cho thuê studio', 'Tổ chức sự kiện', 'Tư vấn']
  const SHOW_KINDS = ['Giấy in', 'Vận chuyển', 'Ăn uống', 'Khách sạn, vé', 'In ấn', 'Thuê thiết bị', 'Flycam', 'Hoa hồng', 'Vũ đoàn', 'Band', 'Âm thanh', 'Ánh sáng', 'Led', 'Sân khấu', 'PG']
  const KINDS = ['Tiền studio', 'Phí quản lý + giữ xe', 'Tiền điện', 'Internet + app', 'Mua sắm thiết bị', 'Lương', 'Thưởng lễ tết', 'Quảng cáo', 'Giấy in', 'Sửa chữa', 'Thuế']
  const KEY = 'anh' // Dùng chung phiên đăng nhập với trang ảnh.
  const store = (s) => {
    try {
      return s.getItem(KEY)
    } catch (e) {
      return null
    }
  }
  let auth = demo ? 'demo' : ''
  if (!auth) {
    const t = store(sessionStorage) || store(localStorage)
    if (t) auth = 'Photos ' + t
  }
  let book = null
  let month = ''
  /** Thứ hai của tuần đang xem ở trang Phân công. */
  let week = ''
  let find = { q: '', who: '' }
  const app = document.getElementById('app')

  function h(tag, props, ...kids) {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(props || {})) {
      if (v === false || v == null) continue
      if (k.startsWith('on')) el[k] = v
      else if (k === 'value') el.value = v
      else el.setAttribute(k, v === true ? '' : v)
    }
    el.append(...kids.flat(3).filter((x) => x != null && x !== false))
    return el
  }
  let hide = 0
  function toast(text, undo) {
    const t = document.getElementById('toast')
    t.replaceChildren(text, ...(undo ? [h('button', { onclick: () => { t.hidden = true; undo() } }, 'Lấy lại')] : []))
    t.hidden = false
    clearTimeout(hide)
    hide = setTimeout(() => (t.hidden = true), undo ? 9000 : 4000)
  }

  // ---- Ngày và tiền. Ngày luôn là chữ YYYY-MM-DD theo giờ Việt Nam, không đổi múi giờ. ----
  const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)
  const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
  const addMonths = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7)
  const wday = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7
  const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
  const dm = (d) => d.slice(8) + '/' + d.slice(5, 7)
  const dmy = (d) => dm(d) + '/' + d.slice(0, 4)
  const vnd = (n) => Math.round(n).toLocaleString('vi-VN') + ' đ'
  const short = (n) => (Math.abs(n) >= 1e6 ? (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tr' : vnd(n))
  const digits = (s) => String(s ?? '').replace(/\D/g, '')
  const parse = (s) => (digits(s) ? Number(digits(s)) : null)
  const group = (s) => (digits(s) ? Number(digits(s)).toLocaleString('vi-VN') : '')
  function moneyInput(value, props) {
    return h('input', { inputmode: 'numeric', autocomplete: 'off', placeholder: '0', maxlength: 16, ...props, value: value == null ? '' : group(value), oninput: (e) => { e.target.value = group(e.target.value); if (props && props.oninput) props.oninput() } })
  }

  // ---- Tính toán ----
  const real = (s) => s.status === 'chot'
  const costOf = (s) => s.staff.reduce((n, x) => n + (x.pay || 0), 0) + s.costs.reduce((n, x) => n + x.amount, 0)
  /** Đã thu đủ tiền. Show chưa có giá hoặc miễn phí thì không tính. Chỉ dùng ở màn hình của tài khoản chính. */
  const isPaid = (s) => real(s) && s.price > 0 && s.paid >= s.price
  const owed = (s) => (real(s) ? Math.max(0, (s.price || 0) - s.paid) : 0)
  const nameOf = (s) => s.title || s.type
  const hours = (s) => (s.start ? s.start + (s.end ? '–' + s.end : '') : '')
  const byTime = (a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')) || a.createdAt - b.createdAt
  function sums(m) {
    const list = book.shows.filter((s) => real(s) && s.date.startsWith(m))
    const rev = list.reduce((n, s) => n + (s.price || 0), 0)
    const cost = list.reduce((n, s) => n + costOf(s), 0)
    const common = book.costs.filter((c) => c.date.startsWith(m)).reduce((n, c) => n + c.amount, 0)
    return { list, rev, cost, common, spent: cost + common, profit: rev - cost - common, owed: list.reduce((n, s) => n + owed(s), 0), blind: list.filter((s) => s.date <= today() && !costOf(s) && (s.price || 0) > 0) }
  }
  /** Người bị xếp hai show trùng giờ trong một ngày. Show thiếu giờ thì không đoán. */
  function clashes(m) {
    const seen = {}
    const out = []
    for (const s of book.shows.filter((x) => x.status !== 'huy' && x.date.startsWith(m) && x.start && x.end)) {
      const end = s.end <= s.start ? '99' : s.end // qua nửa đêm
      for (const p of s.staff) {
        const k = s.date + '|' + p.name.toLowerCase()
        for (const o of seen[k] || []) if (s.start < o.end && o.s.start < end) out.push({ name: p.name, a: o.s, b: s })
        ;(seen[k] ||= []).push({ s, end })
      }
    }
    return out
  }
  const names = () => {
    const m = new Map()
    for (const s of book.shows) for (const p of s.staff) if (!m.has(p.name.toLowerCase())) m.set(p.name.toLowerCase(), p.name)
    return [...m.values()].sort((a, b) => a.localeCompare(b, 'vi'))
  }
  const uniq = (list) => {
    const m = new Map()
    for (const x of list) if (x && !m.has(x.toLowerCase())) m.set(x.toLowerCase(), x)
    return [...m.values()]
  }

  // ---- Máy chủ ----
  async function call(name, data, base = '/api/show/') {
    if (demo) return demo(name, data)
    let r
    try {
      r = await fetch(base + name, { method: data ? 'POST' : 'GET', headers: { ...(auth ? { authorization: auth } : {}), ...(data ? { 'content-type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined })
    } catch (e) {
      throw Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.')
    }
    const j = await r.json().catch(() => ({ error: 'Máy chủ không trả lời đúng. Hãy thử lại.' }))
    if (r.status === 401 && name !== 'login' && auth) {
      forget()
      login('Phiên đăng nhập đã hết, hãy đăng nhập lại.')
      throw Error('')
    }
    if (!r.ok) throw Error(j.error || 'Có lỗi, hãy thử lại.')
    return j
  }
  const run = (fn) => async (e) => {
    const b = e && e.currentTarget && e.currentTarget.tagName === 'BUTTON' ? e.currentTarget : null
    if (b) b.disabled = true
    try {
      await fn(e)
    } catch (x) {
      if (x.message) toast(x.message)
    } finally {
      if (b) b.disabled = false
    }
  }
  function forget() {
    auth = ''
    for (const s of [() => sessionStorage, () => localStorage]) try { s().removeItem(KEY) } catch (e) { /* trình duyệt chặn lưu */ }
  }
  async function refresh() {
    book = await call('all')
    draw()
  }

  // ---- Đăng nhập ----
  function login(note) {
    document.querySelectorAll('dialog').forEach((d) => d.close())
    book = null
    const [name, pw, keep] = [h('input', { id: 'name', autocomplete: 'username', autocapitalize: 'none' }), h('input', { id: 'pw', type: 'password', autocomplete: 'current-password' }), h('input', { id: 'keep', type: 'checkbox', checked: true })]
    const err = h('p', { class: 'bad', role: 'alert' }, note || '')
    const go = h('button', { class: 'pri' }, 'Đăng nhập')
    app.replaceChildren(h('div', { class: 'login' }, h('h1', {}, 'RonManager'), h('p', { class: 'soft' }, 'Quản lý dùng tên admin và mật khẩu quản lý. Nhân viên và freelancer dùng chung tài khoản với trang tải ảnh.'),
      h('form', { class: 'form', onsubmit: async (e) => {
        e.preventDefault()
        go.disabled = true
        try {
          auth = ''
          const r = await call('login', { name: name.value, password: pw.value, keep: keep.checked })
          auth = 'Photos ' + r.token
          try { (keep.checked ? localStorage : sessionStorage).setItem(KEY, r.token) } catch (x) { /* chỉ dùng được tới khi đóng trang */ }
          await refresh()
        } catch (x) {
          err.textContent = x.message
          go.disabled = false
        }
      } }, h('label', { class: 'f' }, 'Tên đăng nhập', name), h('label', { class: 'f' }, 'Mật khẩu', pw), h('label', { class: 'check' }, keep, 'Nhớ đăng nhập 30 ngày'), err, go)))
  }

  // ---- Khung trang ----
  const TABS = { lich: ['Lịch', calendarView], 'phan-cong': ['Phân công', crewView], tien: ['Lợi nhuận', moneyView], 'cong-no': ['Công nợ', debtView], chi: ['Chi phí chung', costView], nhap: ['Nhập từ Sheets', importView] }
  const logout = run(async () => { await call('logout', {}, '/api/photos/').catch(() => {}); forget(); login() })
  function draw() {
    if (!book) return
    if (!book.owner) return crewPage()
    const tab = TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'lich'
    const main = h('main')
    app.replaceChildren(
      ...(demo ? [h('div', { class: 'demo' }, 'Bản dùng thử với số liệu giả. Bạn bấm và sửa thoải mái, tải lại trang là về như cũ.')] : []),
      h('header', {}, h('b', {}, 'Ron', h('i', {}, 'Manager')),
        h('nav', {}, Object.entries(TABS).map(([id, [text]]) => h('button', { 'aria-current': id === tab ? 'page' : null, onclick: () => (location.hash = id) }, text)), !demo && h('button', { onclick: () => (location.href = '/anh') }, 'Trang ảnh')),
        !demo && h('button', { class: 'out', onclick: logout }, 'Đăng xuất')),
      main)
    TABS[tab][1](main)
  }
  addEventListener('hashchange', () => {
    draw()
    scrollTo(0, 0)
  })
  const setMonth = (m) => { month = m; draw() }
  const monthBar = () => h('div', { class: 'month' }, h('button', { 'aria-label': 'Tháng trước', onclick: () => setMonth(addMonths(month, -1)) }, '‹'), h('h1', {}, 'Tháng ' + +month.slice(5) + '/' + month.slice(0, 4)), h('button', { 'aria-label': 'Tháng sau', onclick: () => setMonth(addMonths(month, 1)) }, '›'),
    month !== today().slice(0, 7) && h('button', { style: 'width:auto;padding:8px 14px;font-size:16px', onclick: () => setMonth(today().slice(0, 7)) }, 'Tháng này'))
  const addBtn = (date) => h('button', { class: 'pri', onclick: () => showForm({ date: date || (month === today().slice(0, 7) ? today() : month + '-01') }) }, 'Thêm show')

  function showRow(s, extra) {
    const sub = [hours(s), s.title && s.type, s.place, s.staff.map((p) => p.name).join(', ')].filter(Boolean).join(' · ')
    return h('button', { class: 'item ' + s.status + (isPaid(s) ? ' paid' : ''), onclick: () => showForm(s) }, h('span', {}, h('strong', {}, extra ? extra + ' ' : '', nameOf(s), s.status === 'giu' && h('span', { class: 'tag soft' }, 'Giữ chỗ'), s.status === 'huy' && h('span', { class: 'tag soft' }, 'Đã huỷ')), h('span', { class: 'soft small' }, sub), facesIn(s)),
      h('span', { class: 'num' }, s.price == null ? h('span', { class: 'soft' }, 'Chưa có giá') : vnd(s.price), owed(s) > 0 && h('span', { class: 'bad small', style: 'display:block' }, 'Chưa thu ' + short(owed(s)))))
  }

  // ---- Ảnh đại diện ----
  const faceOf = (name, from) => (from || book).faces[name.normalize('NFC').toLowerCase()] || ''
  /** Ảnh của một người; chưa có ảnh thì hiện chữ cái đầu của tên. */
  function face(name, size, from) {
    const id = faceOf(name, from)
    const cls = 'face' + (size ? ' ' + size : '')
    return id ? h('img', { class: cls, src: demo ? id : '/show/anh/' + id, alt: '', loading: 'lazy' }) : h('span', { class: cls, 'aria-hidden': 'true' }, (name.trim()[0] || '?').toUpperCase())
  }
  const faceBtn = (name, size) => h('button', { type: 'button', class: 'edit', title: 'Đổi ảnh', 'aria-label': 'Đổi ảnh của ' + name, onclick: () => faceForm(name) }, face(name, size))
  /** Chỉ người đã có ảnh, để ô lịch không rối. */
  const facesIn = (s, from) => {
    const list = s.staff.map((p) => p.name).filter((n) => faceOf(n, from))
    return list.length > 0 && h('span', { class: 'faces' }, list.slice(0, 5).map((n) => face(n, 's', from)))
  }
  /** Cắt vuông và thu nhỏ ngay trên máy; ảnh đứng thì lấy phần trên, nơi thường có khuôn mặt. */
  async function square(file) {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(Error('Không mở được ảnh này. Hãy chọn ảnh JPG hoặc PNG.')); img.src = url })
      const [w, t] = [img.naturalWidth, img.naturalHeight]
      const s = Math.min(w, t)
      const c = h('canvas', { class: 'face', width: 256, height: 256 })
      const g = c.getContext('2d')
      g.fillStyle = '#fff'
      g.fillRect(0, 0, 256, 256)
      g.drawImage(img, (w - s) / 2, (t - s) / 5, s, s, 0, 0, 256, 256)
      return c
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  function faceForm(name) {
    let pic = null
    const view = h('div', { style: 'justify-self:center' }, face(name, 'xl'))
    const err = h('p', { class: 'bad', role: 'alert' })
    const file = h('input', { id: 'face-file', type: 'file', accept: 'image/*', hidden: true, onchange: async () => {
      err.textContent = ''
      if (file.files[0]) try { pic = await square(file.files[0]); view.replaceChildren(pic); ok.disabled = false } catch (x) { err.textContent = x.message }
      file.value = ''
    } })
    const send = async (b, text) => { await call('face', { name, ...b }); d.close(); await refresh(); toast(text) }
    const ok = h('button', { class: 'pri', disabled: true, onclick: run(() => send({ data: pic.toDataURL('image/jpeg', 0.85).split(',')[1] }, 'Đã đổi ảnh')) }, 'Lưu')
    const d = dialog('Ảnh đại diện của ' + name, h('div', { class: 'form' }, view, file, h('button', { onclick: () => file.click() }, 'Chọn ảnh'), err,
      h('div', { class: 'row' }, ok, closeBtn(), faceOf(name) && h('button', { class: 'bad', onclick: run(() => send({ action: 'remove' }, 'Đã bỏ ảnh')) }, 'Bỏ ảnh'))))
  }

  // ---- Lịch ----
  function calendarView(main) {
    const q = h('input', { id: 'q', type: 'search', placeholder: 'Tìm tên show, khách, địa điểm', 'aria-label': 'Tìm show', value: find.q, oninput: () => { find.q = q.value; list() } })
    const who = h('select', { id: 'who', 'aria-label': 'Lọc nhân sự', onchange: () => { find.who = who.value; list() } }, h('option', { value: '' }, 'Tất cả nhân sự'), names().map((n) => h('option', { value: n }, n)))
    who.value = find.who
    if (who.selectedIndex < 0) who.value = find.who = ''
    const area = h('div')
    const warn = clashes(month)
    main.append(h('div', { class: 'row' }, monthBar(), h('div', { class: 'grow' }), h('button', { onclick: sendForm }, 'Chép lịch gửi nhân sự'), addBtn()), h('div', { class: 'row' }, h('div', { class: 'grow' }, q), who),
      ...(warn.length ? [h('div', { class: 'warn', role: 'status' }, h('p', {}, h('strong', {}, 'Trùng lịch: '), warn.slice(0, 4).map((c) => c.name + ' ngày ' + dm(c.a.date) + ' (' + nameOf(c.a) + ' ' + hours(c.a) + ' và ' + nameOf(c.b) + ' ' + hours(c.b) + ')').join('; ') + (warn.length > 4 ? '; và ' + (warn.length - 4) + ' chỗ nữa' : '')))] : []), area)
    function list() {
      const text = find.q.trim().toLowerCase()
      const hit = book.shows.filter((s) => (!find.who || s.staff.some((p) => p.name.toLowerCase() === find.who.toLowerCase())) && (!text || [s.title, s.type, s.place, s.customer, s.contact, s.note].join(' ').toLowerCase().includes(text))).sort(byTime)
      // Đang tìm thì tìm trong cả sổ, không chỉ tháng đang xem.
      if (text) return area.replaceChildren(h('p', { class: 'soft', style: 'margin-bottom:12px' }, hit.length + ' show trong cả sổ'), agenda(hit.reverse().slice(0, 200), true))
      const here = hit.filter((s) => s.date.startsWith(month))
      const first = addDays(month + '-01', -wday(month + '-01'))
      const weeks = Math.ceil((wday(month + '-01') + new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate()) / 7)
      const cal = h('div', { class: 'cal' }, WD.map((d) => h('span', {}, d)))
      for (let i = 0; i < weeks * 7; i++) {
        const d = addDays(first, i)
        cal.append(h('div', { class: 'day' + (d.startsWith(month) ? '' : ' off') + (d === today() ? ' now' : '') }, h('button', { 'aria-label': 'Thêm show ngày ' + dm(d), title: 'Thêm show ngày này', onclick: () => showForm({ date: d }) }, String(+d.slice(8))),
          hit.filter((s) => s.date === d).map((s) => h('button', { class: 'chip ' + s.status + (isPaid(s) ? ' paid' : ''), title: nameOf(s) + (isPaid(s) ? ', đã thu đủ' : ''), onclick: () => showForm(s) }, h('b', {}, nameOf(s)), h('span', {}, [s.start, s.staff.map((p) => p.name).join(', ') || 'Chưa có người'].filter(Boolean).join(' · ')), facesIn(s)))))
      }
      const on = here.filter((s) => s.status !== 'huy')
      const left = on.filter((s) => s.date >= today()).length
      const hold = on.filter((s) => s.status === 'giu').length
      const off = here.length - on.length
      const count = h('p', { class: 'count', role: 'status' }, h('strong', { class: 'num' }, on.length + ' show'), ' trong tháng ' + +month.slice(5) + (find.who ? ' có ' + find.who : ''),
        h('span', { class: 'soft' }, [left && left < on.length && on.length - left + ' đã qua', left && left + ' từ hôm nay trở đi', hold && hold + ' đang giữ chỗ', off && off + ' đã huỷ không tính'].filter(Boolean).map((t) => ' · ' + t).join('')))
      area.replaceChildren(count, h('div', { class: 'key' }, h('span', {}, h('i', { class: 'p' }), 'Đã thu đủ tiền'), h('span', {}, h('i', { class: 'y' }), 'Chưa thu đủ hoặc chưa có giá')), cal, here.length ? agenda(here) : h('div', { class: 'agenda' }, h('p', { class: 'soft' }, 'Tháng này chưa có show nào.')))
    }
    function agenda(shows, all) {
      const days = [...new Set(shows.map((s) => s.date))]
      const now = today()
      // Trên điện thoại, tháng này hiện việc sắp tới trước, ngày đã qua xếp xuống dưới, mới nhất ở trên.
      if (!all && month === now.slice(0, 7)) days.sort((a, b) => (a < now) - (b < now) || (a < now ? b.localeCompare(a) : a.localeCompare(b)))
      return h('div', { class: 'agenda' + (all ? ' all' : '') }, days.map((d) => h('section', {}, h('h2', { class: d < now ? 'soft' : '' }, WD[wday(d)] + ' ' + (all ? dmy(d) : dm(d)) + (d === now ? ', hôm nay' : d < now && !all ? ', đã qua' : '')), shows.filter((s) => s.date === d).map((s) => showRow(s)))))
    }
    list()
  }

  // ---- Phân công nhân sự ----
  function crewView(main) {
    const start = week
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
    const move = (n) => { week = n === 0 ? addDays(today(), -wday(today())) : addDays(week, n * 7); draw() }
    const open = book.shows.filter((s) => s.status !== 'huy')
    const inWeek = open.filter((s) => s.date >= days[0] && s.date <= days[6]).sort(byTime)
    const free = open.filter((s) => s.date >= today() && !s.staff.length).sort(byTime)
    const clash = [...new Set(days.map((d) => d.slice(0, 7)))].flatMap(clashes)
    const hit = (s, n) => clash.some((c) => (c.a.id === s.id || c.b.id === s.id) && c.name.toLowerCase() === n.toLowerCase())
    main.append(h('div', { class: 'row' }, h('div', { class: 'month' }, h('button', { 'aria-label': 'Tuần trước', onclick: () => move(-1) }, '‹'), h('h1', {}, dm(days[0]) + ' – ' + dm(days[6])), h('button', { 'aria-label': 'Tuần sau', onclick: () => move(1) }, '›'), !days.includes(today()) && h('button', { style: 'width:auto;padding:8px 14px;font-size:16px', onclick: () => move(0) }, 'Tuần này')), h('div', { class: 'grow' }), h('button', { onclick: sendForm }, 'Chép lịch gửi nhân sự')))
    if (free.length) main.append(h('section', {}, h('h2', { style: 'margin-bottom:8px' }, free.length + ' show sắp tới chưa có người'), free.slice(0, 8).map((s) => h('button', { class: 'item', onclick: () => crewForm(s) }, h('span', {}, h('strong', {}, WD[wday(s.date)] + ' ' + dm(s.date) + ' ' + nameOf(s)), h('span', { class: 'soft small' }, [hours(s), s.title && s.type, s.place].filter(Boolean).join(' · '))), h('span', { style: 'color:var(--acc);font-weight:650;margin-left:auto' }, 'Xếp người'))), free.length > 8 && h('p', { class: 'soft small' }, 'Và ' + (free.length - 8) + ' show nữa ở các ngày sau.')))
    const chip = (s, n) => h('button', { class: 'chip ' + s.status + (n && hit(s, n) ? ' clash' : ''), title: nameOf(s), onclick: () => crewForm(s) }, h('b', {}, nameOf(s)), h('span', {}, hours(s) || s.type))
    // Người có lịch trong tuần, rồi tới người đã làm trong 60 ngày gần đây để thấy ai đang rảnh.
    const since = addDays(days[0], -60)
    const busy = (n, list) => list.filter((s) => s.staff.some((p) => p.name.toLowerCase() === n.toLowerCase()))
    const recent = open.filter((s) => s.date >= since && s.date <= days[6])
    const people = names().map((n) => ({ n, list: busy(n, inWeek) })).filter((x) => x.list.length || busy(x.n, recent).length).sort((a, b) => b.list.length - a.list.length)
    const none = inWeek.filter((s) => !s.staff.length)
    const line = (name, sub, list, n) => h('tr', {}, h('th', { scope: 'row' }, n ? h('span', { class: 'withface' }, faceBtn(n), h('span', {}, name)) : name, h('span', { class: 'soft small', style: 'display:block;font-weight:400' }, sub)), days.map((d) => h('td', {}, list.filter((s) => s.date === d).map((s) => chip(s, n)))))
    main.append(people.length || none.length ? h('div', { class: 'board' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Nhân sự'), days.map((d) => h('th', { class: d === today() ? 'now' : '' }, WD[wday(d)] + ' ' + dm(d))))), h('tbody', {}, none.length > 0 && line('Chưa xếp', none.length + ' show', none), people.map((x) => line(x.n, x.list.length ? x.list.length + ' show' : 'Rảnh', x.list, x.n))))) : h('p', { class: 'soft' }, 'Chưa có nhân sự nào. Bấm vào một show để xếp người.'),
      h('p', { class: 'soft small' }, 'Bấm vào show để đổi người. Viền đỏ là trùng giờ.'),
      h('section', {}, h('div', { class: 'row', style: 'margin-bottom:8px' }, h('h2', { class: 'grow' }, 'Tài khoản nhân sự'), h('button', { onclick: () => accountForm() }, 'Tạo tài khoản')), h('p', { class: 'soft small', style: 'margin-bottom:10px' }, 'Dùng chung với tài khoản nhân viên và freelancer ở trang ảnh. Mỗi người chỉ xem lịch được xếp cho mình, không thấy số tiền, khách hàng và ghi chú riêng.'),
        book.crew.length ? book.crew.map((a) => h('div', { class: 'item' }, a.name && faceBtn(a.name), h('span', { class: 'grow' }, h('strong', {}, a.name || a.login), h('span', { class: 'soft small' }, (a.name ? 'Tên đăng nhập ' + a.login : 'Chưa xem được lịch, cần chọn tên trong lịch') + (a.lastLogin ? ', vào lần cuối ' + new Date(a.lastLogin).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ', chưa đăng nhập'))),
          h('span', { class: 'row' }, a.name && h('button', { onclick: () => preview(a.name) }, 'Xem như ' + a.name), h('button', { onclick: () => accountForm(a) }, a.name ? 'Sửa' : 'Cho xem lịch')))) : h('p', { class: 'soft' }, 'Chưa có tài khoản nào.')))
    // Bảng rộng hơn màn hình điện thoại: cuộn sẵn tới cột hôm nay.
    const box = main.querySelector('.board')
    const now = box && box.querySelector('thead .now')
    if (now) box.scrollLeft = now.offsetLeft - box.querySelector('th').offsetWidth
  }
  const preview = run(async (name) => { const r = await call('mine', { name }); dialog('Màn hình của ' + name, crewList(r), h('div', { class: 'row foot' }, closeBtn())) })
  const slug = (v) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '')
  function accountForm(a) {
    const [who, whoList] = datalist(names())
    const f = { name: h('input', { id: 'a-name', list: who, maxlength: 60, required: true, value: a ? a.name || names().find((n) => slug(n) === slug(a.login)) || '' : '' }), login: h('input', { id: 'a-login', autocapitalize: 'none', autocomplete: 'off', maxlength: 40, value: a ? a.login : '', disabled: Boolean(a) }), pw: h('input', { id: 'a-pw', autocomplete: 'off', autocapitalize: 'none', maxlength: 100 }) }
    if (!a) f.name.onchange = () => { if (!f.login.value) f.login.value = slug(f.name.value) }
    const err = h('p', { class: 'bad', role: 'alert' })
    const d = dialog(a ? 'Sửa tài khoản ' + a.login : 'Tạo tài khoản nhân sự', h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault()
      const [login, password] = [f.login.value.trim().toLowerCase(), f.pw.value]
      try {
        await call('crew', { action: a ? 'update' : 'create', login, name: f.name.value, password })
        d.close()
        await refresh()
        if (password) handOver(login, password)
      } catch (x) {
        err.textContent = x.message
      }
    } }, h('label', { class: 'f' }, 'Tên trong lịch', f.name, h('span', { class: 'soft small', style: 'font-weight:400' }, 'Phải giống tên bạn xếp trong show.')), h('label', { class: 'f' }, 'Tên đăng nhập', f.login), h('label', { class: 'f' }, a ? 'Mật khẩu mới cho cả hai trang, để trống nếu không đổi' : 'Mật khẩu, ít nhất 8 ký tự', f.pw), err, whoList,
    h('div', { class: 'row' }, h('button', { class: 'pri' }, 'Lưu'), closeBtn(), a && a.name && h('button', { type: 'button', class: 'bad', onclick: run(async () => { await call('crew', { action: 'remove', login: a.login }); d.close(); await refresh(); toast(a.login + ' không xem được lịch nữa, vẫn vào được trang ảnh') }) }, 'Ngừng cho xem lịch'))))
  }
  function handOver(login, password) {
    const text = 'RonManager: xem lịch show của bạn\n' + (demo ? 'https://photo.ronentertainment.com' : location.origin) + '/show\nTên đăng nhập: ' + login + '\nMật khẩu: ' + password
    dialog('Gửi cho nhân sự', h('div', { class: 'form' }, h('p', { class: 'soft' }, 'Chép ngay, mật khẩu không xem lại được sau khi đóng.'), h('pre', { class: 'copy' }, text), h('div', { class: 'row' }, h('button', { class: 'pri', onclick: run(async () => { await navigator.clipboard.writeText(text).catch(() => { throw Error('Trình duyệt không cho chép. Hãy bấm giữ vào chữ để chép.') }); toast('Đã chép') }) }, 'Chép'), closeBtn())))
  }
  /** Lịch của một nhân sự: việc sắp tới trước, đã qua xếp dưới. */
  function crewList(r) {
    const now = today()
    const card = (s) => {
      const mates = s.staff.map((p) => p.name).filter((n) => n.toLowerCase() !== r.name.toLowerCase())
      const phone = (/(?:\+84|0)[\d .]{8,12}\d/.exec(s.contact) || [''])[0]
      return h('div', { class: 'item job' }, h('span', {}, h('strong', {}, [hours(s), nameOf(s)].filter(Boolean).join(' '), s.status === 'giu' && h('span', { class: 'tag soft' }, 'Chưa chốt')), s.title && s.type && h('span', { class: 'soft' }, s.type),
        s.place && h('span', {}, h('a', { href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.place), target: '_blank', rel: 'noopener noreferrer' }, s.place)), s.contact && h('span', {}, 'Liên hệ: ', phone ? h('a', { href: 'tel:' + phone.replace(/[ .]/g, '') }, s.contact) : s.contact), mates.length > 0 && h('span', {}, 'Làm cùng: ' + mates.join(', '), facesIn({ staff: mates.map((name) => ({ name })) }, r)), s.brief && h('span', { style: 'white-space:pre-wrap' }, 'Lưu ý: ' + s.brief)))
    }
    const block = (list) => h('div', { class: 'agenda all' }, [...new Set(list.map((s) => s.date))].map((d) => h('section', {}, h('h2', {}, WD[wday(d)] + ' ' + dm(d) + (d === now ? ', hôm nay' : d === addDays(now, 1) ? ', ngày mai' : '')), list.filter((s) => s.date === d).map(card))))
    const next = r.shows.filter((s) => s.date >= now).sort(byTime)
    const past = r.shows.filter((s) => s.date < now).sort(byTime).reverse()
    return h('div', { class: 'panel', style: 'gap:20px' }, next.length ? block(next) : h('p', { class: 'soft' }, 'Chưa có show nào sắp tới.'), past.length > 0 && h('details', {}, h('summary', {}, past.length + ' show đã làm trong 60 ngày qua'), block(past)))
  }
  function crewPage() {
    app.replaceChildren(h('header', {}, h('b', {}, 'Ron', h('i', {}, 'Manager')), h('nav', {}, h('button', { onclick: () => (location.href = '/anh') }, 'Trang ảnh')), h('button', { class: 'out', onclick: logout }, 'Đăng xuất')),
      h('main', { style: 'max-width:760px' }, ...(book.name ? [h('div', { class: 'withface' }, faceBtn(book.name, 'l'), h('div', {}, h('h1', {}, 'Lịch của ' + book.name), h('p', { class: 'soft small' }, 'Bấm vào ảnh để đổi ảnh đại diện.'))), crewList(book)] : [h('h1', {}, 'Chưa xem được lịch'), h('p', { class: 'soft' }, 'Tài khoản ' + book.login + ' chưa được gắn với tên trong lịch. Hãy nhờ quản lý mở mục Phân công và bấm Cho xem lịch.')])))
  }
  /** Chọn người cho một show, thấy ngay ai đã có việc ngày đó. Tiền công đã ghi của người còn lại giữ nguyên. */
  function crewForm(s) {
    const on = new Map(s.staff.map((p) => [p.name.toLowerCase(), p]))
    const list = h('div', { class: 'form', style: 'gap:4px' })
    const add = (name, top) => {
      const other = book.shows.filter((x) => x.id !== s.id && x.date === s.date && x.status !== 'huy' && x.staff.some((p) => p.name.toLowerCase() === name.toLowerCase()))
      const c = h('input', { type: 'checkbox', checked: on.has(name.toLowerCase()) || top })
      const row = h('label', { class: 'check' }, c, face(name), h('span', { class: 'grow' }, name, other.length > 0 && h('span', { class: 'soft small', style: 'display:block' }, 'Ngày này đã có: ' + other.map((x) => [nameOf(x), hours(x)].filter(Boolean).join(' ')).join(', '))))
      row.pick = () => (c.checked ? on.get(name.toLowerCase()) || { name, pay: null } : null)
      row.key = name.toLowerCase()
      top ? list.prepend(row) : list.append(row)
      return c
    }
    const all = names()
    all.sort((a, b) => on.has(b.toLowerCase()) - on.has(a.toLowerCase())).forEach((n) => add(n))
    const extra = h('input', { id: 'crew-new', placeholder: 'Tên người mới', maxlength: 60, 'aria-label': 'Tên người mới' })
    const push = () => {
      const name = extra.value.replace(/\s+/g, ' ').trim()
      if (!name) return
      const old = [...list.children].find((r) => r.key === name.toLowerCase())
      if (old) old.querySelector('input').checked = true
      else add(name, true)
      extra.value = ''
    }
    const err = h('p', { class: 'bad', role: 'alert' })
    const d = dialog('Xếp người', h('form', { class: 'form', onsubmit: (e) => {
      e.preventDefault()
      push()
      call('show', { ...s, staff: [...list.children].map((r) => r.pick()).filter(Boolean) }).then(async () => { d.close(); await refresh(); toast('Đã xếp người') }).catch((x) => (err.textContent = x.message))
    } }, h('p', {}, h('strong', {}, nameOf(s)), h('br'), h('span', { class: 'soft' }, [WD[wday(s.date)] + ' ' + dm(s.date), hours(s), s.place].filter(Boolean).join(' · '))), list, h('div', { class: 'row' }, h('div', { class: 'grow' }, extra), h('button', { type: 'button', onclick: push }, 'Thêm')), err,
    h('div', { class: 'row foot' }, h('button', { class: 'pri' }, 'Lưu'), closeBtn(), h('button', { type: 'button', onclick: () => { d.close(); showForm(s) } }, 'Mở show'))))
  }

  /** Lịch dạng chữ để dán vào Zalo: không có số tiền. */
  function sendForm() {
    const from = h('input', { type: 'date', id: 'from', value: today() })
    const to = h('input', { type: 'date', id: 'to', value: addDays(today(), 6) })
    const who = h('select', { id: 'send-who' }, h('option', { value: '' }, 'Tất cả'), names().map((n) => h('option', { value: n }, n)))
    const out = h('pre', { class: 'copy' })
    const text = () => {
      const list = book.shows.filter((s) => s.status !== 'huy' && s.date >= from.value && s.date <= to.value && (!who.value || s.staff.some((p) => p.name.toLowerCase() === who.value.toLowerCase()))).sort(byTime)
      if (!list.length) return ''
      return [...new Set(list.map((s) => s.date))].map((d) => WD[wday(d)] + ' ' + dm(d) + '\n' + list.filter((s) => s.date === d).map((s) => ['• ' + [hours(s), nameOf(s) + (s.status === 'giu' ? ' (giữ chỗ)' : '')].filter(Boolean).join(' '), s.title && s.type && '  Dịch vụ: ' + s.type, s.place && '  Địa điểm: ' + s.place, '  Nhân sự: ' + (s.staff.map((p) => p.name).join(', ') || 'chưa xếp'), s.contact && '  Liên hệ: ' + s.contact, s.brief && '  Lưu ý: ' + s.brief].filter(Boolean).join('\n')).join('\n')).join('\n\n')
    }
    const copy = h('button', { class: 'pri', onclick: run(async () => { await navigator.clipboard.writeText(text()).catch(() => { throw Error('Trình duyệt không cho chép. Hãy bấm giữ vào chữ để chép.') }); toast('Đã chép, dán vào Zalo là xong') }) }, 'Chép')
    const show = () => { out.textContent = text() || 'Không có show nào trong khoảng này.'; copy.disabled = !text() }
    for (const x of [from, to, who]) x.onchange = show
    show()
    dialog('Chép lịch gửi nhân sự', h('div', { class: 'form' }, h('p', { class: 'soft' }, 'Không có số tiền và ghi chú riêng.'), h('div', { class: 'g' }, h('label', { class: 'f' }, 'Từ ngày', from), h('label', { class: 'f' }, 'Đến ngày', to)), h('label', { class: 'f' }, 'Nhân sự', who), out, h('div', { class: 'row' }, copy, closeBtn())))
  }

  const closeBtn = (text) => h('button', { type: 'button', onclick: (e) => e.currentTarget.closest('dialog').close() }, text || 'Đóng')
  function dialog(title, ...kids) {
    const d = h('dialog', { 'aria-label': title }, h('h2', { style: 'margin-bottom:14px' }, title), ...kids)
    d.addEventListener('close', () => d.remove())
    document.body.append(d)
    d.showModal()
    return d
  }

  // ---- Thêm, sửa show ----
  let seq = 0
  function datalist(values) {
    const id = 'dl' + ++seq
    return [id, h('datalist', { id }, values.map((v) => h('option', { value: v })))]
  }
  /** Các dòng tên + số tiền: nhân sự, chi phí. */
  function lines(items, values, placeholder, amountLabel, change) {
    const [id, dl] = datalist(values)
    const box = h('div', { class: 'form', style: 'gap:8px' })
    const add = (name, amount, note) => {
      const n = h('input', { list: id, placeholder, 'aria-label': placeholder, value: name || '', maxlength: 80, oninput: change })
      const m = moneyInput(amount, { placeholder: amountLabel, 'aria-label': amountLabel, oninput: change })
      const row = h('div', { class: 'ln' }, n, m, h('button', { type: 'button', 'aria-label': 'Bỏ dòng này', onclick: () => { row.remove(); change() } }, '×'))
      row.read = () => ({ name: n.value.trim(), amount: parse(m.value), note: note || '' })
      box.append(row)
      return n
    }
    items.forEach((x) => add(x.name, x.amount, x.note))
    return { el: [box, dl], add, read: () => [...box.children].map((r) => r.read()).filter((x) => x.name || x.amount) }
  }
  function showForm(s) {
    const isNew = !s.id
    const x = { start: '', end: '', title: '', type: '', status: 'chot', place: '', customer: '', contact: '', brief: '', note: '', price: null, paid: 0, staff: [], costs: [], ...s }
    const [types, typeList] = datalist(uniq([...TYPES, ...book.shows.map((y) => y.type)]))
    const [custs, custList] = datalist(uniq(book.shows.map((y) => y.customer)))
    const [places, placeList] = datalist(uniq(book.shows.map((y) => y.place)))
    const f = {
      title: h('input', { id: 'f-title', value: x.title, maxlength: 200, placeholder: 'Ví dụ: Tiệc cưới anh Minh' }), type: h('input', { id: 'f-type', value: x.type, list: types, maxlength: 80 }),
      date: h('input', { id: 'f-date', type: 'date', value: x.date, required: true }), start: h('input', { id: 'f-start', type: 'time', value: x.start }), end: h('input', { id: 'f-end', type: 'time', value: x.end }),
      place: h('input', { id: 'f-place', value: x.place, list: places, maxlength: 300 }), customer: h('input', { id: 'f-customer', value: x.customer, list: custs, maxlength: 200 }), contact: h('input', { id: 'f-contact', value: x.contact, maxlength: 200, placeholder: 'Tên và số điện thoại' }),
      brief: h('textarea', { id: 'f-brief', rows: 2, maxlength: 2000, placeholder: 'Ví dụ: có mặt 15h30, mang theo bọc nilon' }), note: h('textarea', { id: 'f-note', rows: 2, maxlength: 2000 }), status: h('select', { id: 'f-status' }, h('option', { value: 'chot' }, 'Đã chốt'), h('option', { value: 'giu' }, 'Giữ chỗ, chưa chốt'), h('option', { value: 'huy' }, 'Đã huỷ')),
      days: h('input', { id: 'f-days', type: 'number', min: 1, max: 31, value: 1, inputmode: 'numeric' }), price: moneyInput(x.price, { id: 'f-price', oninput: () => sum() }), paid: moneyInput(x.paid || null, { id: 'f-paid', oninput: () => sum() })
    }
    f.note.value = x.note
    f.brief.value = x.brief
    f.status.value = x.status
    const staff = lines(x.staff.map((p) => ({ name: p.name, amount: p.pay })), names(), 'Tên', 'Tiền công', () => sum())
    const costs = lines(x.costs.map((c) => ({ name: c.kind, amount: c.amount, note: c.note })), uniq([...SHOW_KINDS, ...book.shows.flatMap((y) => y.costs.map((c) => c.kind))]), 'Khoản chi', 'Số tiền', () => sum())
    const total = h('div', { class: 'sum', role: 'status' })
    const err = h('p', { class: 'bad', role: 'alert' })
    function sum() {
      const price = parse(f.price.value) || 0
      const cost = [...staff.read(), ...costs.read()].reduce((n, c) => n + (c.amount || 0), 0)
      const left = price - (parse(f.paid.value) || 0)
      total.replaceChildren(h('span', {}, 'Chi phí ', h('b', { class: 'num' }, vnd(cost))), h('span', {}, 'Lãi ', h('b', { class: 'num ' + (price < cost ? 'bad' : 'ok') }, vnd(price - cost))), h('span', {}, 'Còn phải thu ', h('b', { class: 'num' }, vnd(Math.max(0, left)))))
    }
    sum()
    const read = () => ({ ...Object.fromEntries(['title', 'type', 'date', 'start', 'end', 'place', 'customer', 'contact', 'brief', 'note', 'status'].map((k) => [k, f[k].value])), price: parse(f.price.value), paid: parse(f.paid.value), staff: staff.read().map((p) => ({ name: p.name, pay: p.amount })), costs: costs.read().map((c) => ({ kind: c.name, amount: c.amount, note: c.note })) })
    const save = h('button', { class: 'pri' }, 'Lưu')
    let clean = ''
    const d = dialog(isNew ? 'Thêm show' : 'Sửa show', h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault()
      save.disabled = true
      try {
        await call('show', { ...read(), id: x.id, rev: x.rev, days: isNew ? +f.days.value : 1 })
        month = f.date.value.slice(0, 7)
        clean = null
        d.close()
        await refresh()
        toast('Đã lưu')
      } catch (z) {
        err.textContent = z.message
        save.disabled = false
      }
    } },
    h('label', { class: 'f' }, 'Tên show', f.title), h('div', { class: 'g' }, h('label', { class: 'f' }, 'Loại dịch vụ', f.type), h('label', { class: 'f' }, 'Tình trạng', f.status)),
    h('div', { class: 'g g3' }, h('label', { class: 'f' }, 'Ngày', f.date), h('label', { class: 'f' }, 'Từ', f.start), h('label', { class: 'f' }, 'Đến', f.end)),
    isNew && h('label', { class: 'f' }, 'Số ngày liên tiếp', f.days, h('span', { class: 'soft small', style: 'font-weight:400' }, 'Mỗi ngày thành một show riêng, cùng giá và nhân sự.')),
    h('label', { class: 'f' }, 'Địa điểm', f.place), h('div', { class: 'g' }, h('label', { class: 'f' }, 'Khách hàng', f.customer), h('label', { class: 'f' }, 'Liên hệ', f.contact)),
    h('label', { class: 'f' }, 'Dặn nhân sự', f.brief, h('span', { class: 'soft small', style: 'font-weight:400' }, 'Người được xếp thấy tên show, giờ, địa điểm, liên hệ và phần này.')),
    h('div', { class: 'g' }, h('label', { class: 'f' }, 'Giá show', f.price), h('label', { class: 'f' }, h('span', { class: 'row', style: 'justify-content:space-between;gap:4px' }, 'Đã thu', h('button', { type: 'button', class: 'small', style: 'min-height:28px;padding:0 10px', onclick: () => { f.paid.value = f.price.value; sum() } }, 'Thu đủ')), f.paid)),
    h('fieldset', {}, h('legend', {}, 'Nhân sự và tiền công'), staff.el, h('button', { type: 'button', onclick: () => staff.add().focus() }, 'Thêm người')),
    h('fieldset', {}, h('legend', {}, 'Chi phí khác của show'), costs.el, h('button', { type: 'button', onclick: () => costs.add().focus() }, 'Thêm khoản chi')),
    h('label', { class: 'f' }, 'Ghi chú riêng, chỉ bạn thấy', f.note), total, err, typeList, custList, placeList,
    h('div', { class: 'row foot' }, save, h('button', { type: 'button', onclick: () => d.close() }, 'Đóng'), !isNew && h('button', { type: 'button', onclick: () => { d.close(); showForm({ ...x, ...read(), id: undefined, rev: undefined, paid: 0 }) } }, 'Nhân bản'), !isNew && h('button', { type: 'button', class: 'bad', onclick: run(async () => { await call('show', { action: 'remove', id: x.id }); clean = null; d.close(); await refresh(); toast('Đã xoá ' + nameOf(x), run(async () => { await call('show', { action: 'restore', id: x.id }); await refresh() })) }) }, 'Xoá'))))
    clean = JSON.stringify(read())
    // Bấm Esc khi đang nhập dở thì không mất: lần đầu chỉ nhắc.
    let warned = false
    d.addEventListener('cancel', (e) => {
      if (clean === null || JSON.stringify(read()) === clean || warned) return
      e.preventDefault()
      warned = true
      err.textContent = 'Bạn chưa lưu. Bấm Lưu, hoặc Đóng để bỏ phần vừa nhập.'
    })
  }

  // ---- Lợi nhuận ----
  function moneyView(main) {
    const t = sums(month)
    const year = month.slice(0, 4)
    const all = Array.from({ length: 12 }, (_, i) => ({ m: year + '-' + String(i + 1).padStart(2, '0') })).map((x) => ({ ...x, ...sums(x.m) }))
    const top = Math.max(1, ...all.map((x) => Math.max(x.rev, x.spent)))
    const y = all.reduce((a, x) => ({ rev: a.rev + x.rev, spent: a.spent + x.spent, profit: a.profit + x.profit }), { rev: 0, spent: 0, profit: 0 })
    const group = (key) => {
      const g = new Map()
      for (const s of t.list) key(s, (name, rev, cost) => { const k = name.toLowerCase(); const o = g.get(k) || { name, n: 0, rev: 0, cost: 0 }; o.n++; o.rev += rev; o.cost += cost; g.set(k, o) })
      return [...g.values()]
    }
    const types = group((s, add) => add(s.type || 'Chưa ghi loại', s.price || 0, costOf(s))).sort((a, b) => b.rev - a.rev)
    const people = group((s, add) => s.staff.forEach((p) => add(p.name, 0, p.pay || 0))).sort((a, b) => b.cost - a.cost || b.n - a.n)
    const box = (text, n, cls) => h('div', {}, h('span', { class: 'soft small' }, text), h('strong', { class: 'num ' + (cls || '') }, short(n)), h('span', { class: 'soft small num' }, vnd(n)))
    main.append(h('div', { class: 'row' }, monthBar(), h('div', { class: 'grow' }), h('button', { onclick: goalForm }, book.goal ? 'Đổi mục tiêu' : 'Đặt mục tiêu tháng'), !demo && h('button', { onclick: csv }, 'Tải bảng năm ' + year)))
    if (t.blind.length) main.append(h('div', { class: 'warn' }, h('p', {}, h('strong', {}, t.blind.length + ' show đã làm chưa ghi chi phí nào. '), 'Lợi nhuận tháng này đang cao hơn thực tế.'), h('button', { onclick: () => dialog('Show chưa ghi chi phí', h('div', {}, t.blind.sort(byTime).map((s) => showRow(s, dm(s.date)))), closeBtn()) }, 'Xem các show này')))
    main.append(h('div', { class: 'big' }, box('Doanh thu, ' + t.list.length + ' show', t.rev), box('Chi phí', t.spent), box('Lợi nhuận', t.profit, t.profit < 0 ? 'bad' : 'ok'), box('Chưa thu', t.owed, t.owed ? 'bad' : '')))
    if (book.goal) {
      const pct = Math.round((t.profit / book.goal) * 100)
      main.append(h('div', { class: 'panel', style: 'gap:6px' }, h('span', {}, 'Đạt ' + pct + '% mục tiêu lợi nhuận ' + short(book.goal) + ' của tháng'), h('div', { class: 'meter' }, h('i', { style: 'width:' + Math.min(100, Math.max(0, pct)) + '%' }))))
    }
    main.append(h('div', { class: 'panel' }, h('h2', {}, 'Cả năm ' + year + ': ' + all.reduce((n, x) => n + x.list.length, 0) + ' show, lãi ' + short(y.profit) + ' trên doanh thu ' + short(y.rev)), h('div', { class: 'key' }, h('span', {}, h('i', { class: 'c' }), 'Chi phí'), h('span', {}, h('i'), 'Lợi nhuận'), h('span', { class: 'rev' }, 'Số bên phải: doanh thu, lợi nhuận')),
      h('div', { class: 'year' }, all.map((x) => h('button', { 'aria-pressed': x.m === month, 'aria-label': 'Tháng ' + +x.m.slice(5) + ': ' + x.list.length + ' show, doanh thu ' + vnd(x.rev) + ', chi phí ' + vnd(x.spent) + ', lợi nhuận ' + vnd(x.profit), onclick: () => setMonth(x.m) }, h('span', {}, 'Tháng ' + +x.m.slice(5), h('span', { class: 'soft small num' }, x.list.length + ' show')), h('span', { class: 'track' }, h('i', { class: 'c', style: 'width:' + (x.spent / top) * 100 + '%' }), h('i', { style: 'width:' + (Math.max(0, x.profit) / top) * 100 + '%' })), h('span', { class: 'num rev soft' }, short(x.rev)), h('span', { class: 'num ' + (x.profit < 0 ? 'bad' : '') }, short(x.profit)))))))
    const table = (head, rows) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, head.map((c) => h('th', {}, c)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => h('td', { class: i ? 'num' : '' }, c)))))))
    main.append(h('div', { class: 'two' }, h('div', { class: 'panel' }, h('h2', {}, 'Theo loại dịch vụ'), types.length ? table(['Loại', 'Show', 'Doanh thu', 'Lãi'], types.map((x) => [x.name, String(x.n), short(x.rev), short(x.rev - x.cost)])) : h('p', { class: 'soft' }, 'Tháng này chưa có show nào.'), t.common > 0 && h('p', { class: 'soft small' }, 'Lãi ở bảng này chưa trừ ' + vnd(t.common) + ' chi phí chung.')),
      h('div', { class: 'panel' }, h('h2', {}, 'Tiền công nhân sự'), people.length ? table(['Tên', 'Số show', 'Tiền công'], people.map((x) => [x.name, String(x.n), x.cost ? vnd(x.cost) : 'Chưa ghi'])) : h('p', { class: 'soft' }, 'Tháng này chưa xếp nhân sự.'))))
  }
  function goalForm() {
    const m = moneyInput(book.goal || null, { id: 'goal' })
    const d = dialog('Mục tiêu lợi nhuận mỗi tháng', h('form', { class: 'form', onsubmit: (e) => { e.preventDefault(); run(async () => { await call('goal', { goal: parse(m.value) }); d.close(); await refresh() })() } }, m, h('div', { class: 'row' }, h('button', { class: 'pri' }, 'Lưu'), closeBtn())))
  }
  /** Bảng cả năm mở được bằng Excel. */
  function csv() {
    const year = month.slice(0, 4)
    // Ô bắt đầu bằng = + - @ có thể bị Excel hiểu là công thức.
    const cell = (v) => (typeof v === 'number' ? String(v) : '"' + String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"')
    const rows = [['Ngày', 'Giờ', 'Show', 'Loại', 'Khách hàng', 'Địa điểm', 'Nhân sự', 'Tình trạng', 'Doanh thu', 'Chi phí', 'Lợi nhuận', 'Đã thu', 'Chưa thu', 'Ghi chú'],
      ...book.shows.filter((s) => s.date.startsWith(year)).sort(byTime).map((s) => [dmy(s.date), hours(s), s.title, s.type, s.customer, s.place, s.staff.map((p) => p.name).join(', '), { chot: 'Đã chốt', giu: 'Giữ chỗ', huy: 'Đã huỷ' }[s.status], s.price || 0, costOf(s), (s.price || 0) - costOf(s), s.paid, owed(s), s.note]),
      ...book.costs.filter((c) => c.date.startsWith(year)).map((c) => [dmy(c.date), '', 'Chi phí chung', c.kind, '', '', '', '', 0, c.amount, -c.amount, 0, 0, c.note])]
    const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' })), download: 'ronmanager-' + year + '.csv' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  }

  // ---- Công nợ ----
  function debtView(main) {
    const list = book.shows.filter((s) => owed(s) > 0 && s.date <= today())
    const groups = new Map()
    for (const s of list) {
      const name = s.customer || nameOf(s)
      const k = name.toLowerCase()
      if (!groups.has(k)) groups.set(k, { name, shows: [] })
      groups.get(k).shows.push(s)
    }
    const sorted = [...groups.values()].map((g) => ({ ...g, sum: g.shows.reduce((n, s) => n + owed(s), 0) })).sort((a, b) => b.sum - a.sum)
    main.append(h('h1', {}, list.length ? 'Còn phải thu ' + vnd(sorted.reduce((n, g) => n + g.sum, 0)) : 'Đã thu đủ mọi show'), h('p', { class: 'soft' }, 'Gồm các show đã làm. Gộp theo khách hàng, show chưa ghi khách thì gộp theo tên.'))
    for (const g of sorted) {
      main.append(h('section', {}, h('div', { class: 'row', style: 'margin-bottom:8px' }, h('h2', { class: 'grow' }, g.name, ' ', h('span', { class: 'bad num' }, vnd(g.sum))), h('button', { onclick: () => {
        const d = dialog('Ghi đã thu đủ?', h('p', { style: 'margin-bottom:14px' }, g.name + ': ' + g.shows.length + ' show, ' + vnd(g.sum) + '.'), h('div', { class: 'row' }, h('button', { class: 'pri', onclick: run(async () => { await call('collect', { ids: g.shows.map((s) => s.id) }); d.close(); await refresh(); toast('Đã ghi thu ' + vnd(g.sum)) }) }, 'Đã thu đủ'), closeBtn('Chưa')))
      } }, 'Đã thu đủ')), g.shows.sort(byTime).map((s) => showRow(s, dmy(s.date)))))
    }
  }

  // ---- Chi phí chung ----
  function costView(main) {
    const list = book.costs.filter((c) => c.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date))
    main.append(h('div', { class: 'row' }, monthBar(), h('div', { class: 'grow' }), h('button', { class: 'pri', onclick: () => costForm({}) }, 'Thêm khoản chi')), h('p', { class: 'soft' }, 'Các khoản không thuộc show nào: tiền studio, điện, internet, mua thiết bị. Chi phí của từng show thì ghi trong show đó.'),
      h('h2', {}, 'Tổng ' + vnd(list.reduce((n, c) => n + c.amount, 0))),
      h('div', {}, list.length ? list.map((c) => h('button', { class: 'item', onclick: () => costForm(c) }, h('span', {}, h('strong', {}, c.kind), h('span', { class: 'soft small' }, [dm(c.date), c.note].filter(Boolean).join(' · '))), h('span', { class: 'num' }, vnd(c.amount)))) : h('p', { class: 'soft' }, 'Tháng này chưa ghi khoản chi chung nào.')))
  }
  function costForm(c) {
    const [kinds, kindList] = datalist(uniq([...KINDS, ...book.costs.map((x) => x.kind)]))
    const f = { kind: h('input', { id: 'c-kind', list: kinds, value: c.kind || '', maxlength: 80 }), amount: moneyInput(c.amount, { id: 'c-amount' }), date: h('input', { id: 'c-date', type: 'date', required: true, value: c.date || (month === today().slice(0, 7) ? today() : month + '-01') }), note: h('input', { id: 'c-note', value: c.note || '', maxlength: 500 }) }
    const err = h('p', { class: 'bad', role: 'alert' })
    const d = dialog(c.id ? 'Sửa khoản chi' : 'Thêm khoản chi', h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault()
      try {
        await call('cost', { id: c.id, kind: f.kind.value, amount: parse(f.amount.value), date: f.date.value, note: f.note.value })
        month = f.date.value.slice(0, 7)
        d.close()
        await refresh()
      } catch (x) {
        err.textContent = x.message
      }
    } }, h('label', { class: 'f' }, 'Loại chi phí', f.kind), h('div', { class: 'g' }, h('label', { class: 'f' }, 'Số tiền', f.amount), h('label', { class: 'f' }, 'Ngày', f.date)), h('label', { class: 'f' }, 'Ghi chú', f.note), err, kindList,
    h('div', { class: 'row' }, h('button', { class: 'pri' }, 'Lưu'), closeBtn(), c.id && h('button', { type: 'button', class: 'bad', onclick: run(async () => { await call('cost', { action: 'remove', id: c.id }); d.close(); await refresh(); toast('Đã xoá ' + c.kind, run(async () => { await call('cost', { action: 'restore', id: c.id }); await refresh() })) }) }, 'Xoá'))))
  }

  // ---- Nhập từ Google Sheets ----
  /** Tách bảng chép từ Google Sheets: ô có xuống dòng được bọc trong dấu ngoặc kép. */
  function cells(text) {
    const rows = [[]]
    let cell = ''
    let quoted = false
    const src = text.replace(/\r\n?/g, '\n')
    for (let i = 0; i < src.length; i++) {
      const c = src[i]
      if (quoted) {
        if (c === '"' && src[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false
        else cell += c
      } else if (c === '"' && cell === '') quoted = true
      else if (c === '\t' || c === '\n') { rows[rows.length - 1].push(cell); cell = ''; if (c === '\n') rows.push([]) } else cell += c
    }
    rows[rows.length - 1].push(cell)
    return rows
  }
  /** Cột tính từ ô ngày: loại +1, số tiền +3, chi +4, ghi chú +6, nhân sự +8, chưa thu +11 (tab Thu nhập); tab Chi phí giống tới cột ghi chú. */
  function readSheet(text, what) {
    const rows = []
    const skipped = []
    for (const r of cells(text)) {
      const d = r.findIndex((c, i) => i < 3 && /^\s*\d{1,2}\/\d{1,2}\/\d{4}\s*$/.test(c))
      const at = (n) => (r[d + n] || '').trim()
      if (d < 0) { if (r.some((c) => /\d{4,}/.test(digits(c)) || /foc/i.test(c))) skipped.push(r); continue }
      const [dd, mm, yy] = r[d].trim().split('/')
      const date = yy + '-' + mm.padStart(2, '0') + '-' + dd.padStart(2, '0')
      if (!(+mm >= 1 && +mm <= 12) || addDays(yy + '-' + mm.padStart(2, '0') + '-01', dd - 1) !== date) { skipped.push(r); continue }
      const amount = /foc/i.test(at(3)) ? 0 : parse(at(3))
      if (what === 'chi') { if (amount) rows.push({ date, kind: at(1), amount, note: at(6) }); else if (at(1) || at(6)) skipped.push(r); continue }
      if (!at(1) && !at(6) && amount === null) continue
      const due = Math.min(amount || 0, parse(at(11)) || 0)
      const spent = parse(at(4))
      rows.push({ date, type: at(1), title: at(6).replace(/\s+/g, ' ').slice(0, 200), price: amount, paid: (amount || 0) - due, status: 'chot', staff: at(8).split(/\s*(?:\+|,|\n)\s*/).map((n) => n.trim()).filter(Boolean).map((name) => ({ name, pay: null })), costs: spent ? [{ kind: 'Chi trong bảng cũ', amount: spent, note: '' }] : [], note: at(6).length > 200 ? at(6) : '' })
    }
    return { rows, skipped }
  }
  function importView(main) {
    const what = h('select', { id: 'what' }, h('option', { value: 'thu' }, 'Tab Thu nhập'), h('option', { value: 'chi' }, 'Tab Chi phí'))
    const box = h('textarea', { id: 'paste', rows: 7, placeholder: 'Dán vào đây' })
    const out = h('div', { class: 'panel' })
    const look = () => {
      if (!box.value.trim()) return out.replaceChildren()
      const { rows, skipped } = readSheet(box.value, what.value)
      const cost = what.value === 'chi'
      const sum = (fn) => rows.reduce((n, r) => n + fn(r), 0)
      if (!rows.length) return out.replaceChildren(h('p', { class: 'bad' }, 'Không thấy dòng nào có ngày dạng 31/12/2026. Hãy chép cả cột Ngày.'))
      const dates = rows.map((r) => r.date).sort()
      out.replaceChildren(h('h2', {}, rows.length + (cost ? ' khoản chi' : ' show') + ', từ ' + dmy(dates[0]) + ' đến ' + dmy(dates[dates.length - 1])),
        h('div', { class: 'sum' }, cost ? h('span', {}, 'Tổng chi ', h('b', { class: 'num' }, vnd(sum((r) => r.amount)))) : [h('span', {}, 'Tổng thu ', h('b', { class: 'num' }, vnd(sum((r) => r.price || 0)))), h('span', {}, 'Chưa thu ', h('b', { class: 'num' }, vnd(sum((r) => (r.price || 0) - r.paid))))]),
        h('p', { class: 'soft' }, 'So hai số này với bảng của bạn. Khớp thì bấm Nhập.'),
        ...(skipped.length ? [h('p', { class: 'bad' }, 'Bỏ qua ' + skipped.length + ' dòng không rõ ngày hoặc số tiền: ' + skipped.slice(0, 5).map((r) => r.filter((c) => c.trim()).join(' ').slice(0, 70)).join('; '))] : []),
        h('div', {}, h('button', { class: 'pri', onclick: run(async () => {
          const r = await call('import', { what: what.value, rows })
          box.value = ''
          month = dates[dates.length - 1].slice(0, 7)
          book = await call('all')
          out.replaceChildren(h('p', { class: 'ok' }, 'Đã nhập ' + r.added + ' dòng mới' + (r.old ? ', bỏ qua ' + r.old + ' dòng đã có' : '') + '.'))
        }) }, 'Nhập ' + rows.length + ' dòng')))
    }
    box.oninput = what.onchange = look
    main.append(h('h1', {}, 'Nhập dữ liệu cũ'), h('p', { class: 'soft' }, 'Mở bảng doanh thu trên Google Sheets, chọn các dòng cần lấy từ cột Ngày tới cột Chưa thu, bấm chép rồi dán vào ô dưới. Bảng trên Google Sheets giữ nguyên.'), h('p', { class: 'soft' }, 'Dán lại nhiều lần không bị trùng. Dòng đã sửa giá, ngày hoặc ghi chú trong bảng sẽ vào thành show mới.'), h('label', { class: 'f' }, 'Đang dán từ', what), h('label', { class: 'f' }, 'Nội dung', box), out)
  }

  month = today().slice(0, 7)
  week = addDays(today(), -wday(today()))
  // Mở lại app sau khi để nền: lấy dữ liệu mới, trừ khi đang nhập dở.
  let seen = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) seen = Date.now()
    else if (book && Date.now() - seen > 60000 && !document.querySelector('dialog') && location.hash !== '#nhap') refresh().catch(() => {})
  })
  if (!auth) return login()
  refresh().catch((e) => { if (e.message) login(e.message) })
}
