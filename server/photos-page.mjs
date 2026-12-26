// Giao diện trang quản lý ảnh sự kiện (/anh), dùng được trên điện thoại lẫn máy tính.
// Mọi chữ lấy từ máy chủ (tên sự kiện, tên booth...) đều đưa vào bằng textContent, không ghép vào HTML.
const CSS = `:root{--bg:#131211;--card:#1e1c1b;--line:#383432;--ink:#f6f3f0;--soft:#b3aca6;--acc:#ff6a1a;--on:#1a0d04;--bad:#ff9d8f}
*{box-sizing:border-box;min-width:0}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-text-size-adjust:100%}
button,input,select{font:inherit;color:inherit}
button,.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 16px;border:1px solid var(--line);border-radius:10px;background:var(--card);cursor:pointer;text-decoration:none;color:inherit}
button:hover,.btn:hover{border-color:var(--soft)}button:disabled{opacity:.5;cursor:default}
.pri{background:var(--acc);border-color:var(--acc);color:var(--on);font-weight:650}.bad{color:var(--bad)}
input:not([type=checkbox]),select{width:100%;min-height:44px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:#0c0b0b}
input[type=checkbox]{width:20px;height:20px;accent-color:var(--acc);flex:none;margin:0}
:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
h1{font-size:clamp(26px,4vw,38px);line-height:1.12;margin:0;overflow-wrap:anywhere;text-wrap:balance}h2{font-size:20px;margin:0}p{margin:0}
.soft{color:var(--soft)}.small{font-size:14px}
header{display:flex;flex-wrap:wrap;align-items:center;gap:4px 20px;padding:10px max(16px,3vw);border-bottom:1px solid var(--line)}
header b{font-size:18px}header b i{font-style:normal;color:var(--acc)}
nav{display:flex;gap:4px;overflow-x:auto}header button{border-color:transparent;background:none;padding:8px 12px;white-space:nowrap}
header button[aria-current]{background:var(--card);font-weight:650}header .out{margin-left:auto}
@media(max-width:640px){header nav{order:1;flex-basis:100%;margin-inline:-12px}}
main{max-width:1500px;margin:0 auto;padding:28px max(16px,3vw) 120px;display:grid;gap:20px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}.row>.grow{flex:1 1 240px}.row>select{flex:0 1 240px}
.events{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:18px}
.event{display:block;padding:0;text-align:left;overflow:hidden;border-radius:14px}
.card{display:grid;gap:8px;align-content:start}.event{width:100%}
.event img,.event .none{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;object-position:50% 25%;background:#0c0b0b}
.event .none{display:grid;place-items:center;color:var(--soft);font-size:14px}
.event div{padding:12px 14px 14px}.event strong{display:block;font-size:17px;line-height:1.3;overflow-wrap:anywhere}
.days{display:flex;gap:8px;overflow-x:auto;padding:3px}.days button{flex:none;border-radius:99px}.days [aria-pressed=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.shots{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(160px,45%),1fr));gap:12px}
.shots li{position:relative}
.shots .pic{display:block;width:100%;padding:0;overflow:hidden;border-radius:10px;text-align:left}
.shots img{display:block;width:100%;aspect-ratio:3/4;object-fit:contain;background:#0c0b0b}
.shots .pic span{display:block;padding:6px 10px 8px;font-size:14px;color:var(--soft)}
.shots label{position:absolute;top:0;left:0;width:48px;height:48px;display:grid;place-items:center;cursor:pointer}
.shots label span{display:grid;place-items:center;width:30px;height:30px;border-radius:8px;background:rgba(0,0,0,.65)}
.choosing .pic:hover{border-color:var(--acc)}.shots li.on .pic{border-color:var(--acc);box-shadow:0 0 0 2px var(--acc)}
.bar{position:fixed;inset:auto 0 0;z-index:2;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:center;padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px));background:#262322;border-top:1px solid var(--line)}
.bar strong{margin-right:8px}
.list{display:grid;gap:10px;max-width:900px}.item{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--card)}.item>div:first-child{flex:1 1 240px;overflow-wrap:anywhere}
.login{max-width:380px;margin:0 auto;padding:14vh 20px 40px;display:grid;gap:16px}.login form,.form{display:grid;gap:14px}
label.f{display:grid;gap:6px;font-weight:600}.f input{font-weight:400}.check{display:flex;gap:10px;align-items:center;min-height:36px;cursor:pointer}
dialog{color:inherit;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px;width:min(520px,calc(100vw - 24px));max-height:calc(100dvh - 24px)}dialog::backdrop{background:rgba(0,0,0,.72)}
.pick{display:grid;max-height:34vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:6px 12px}
.view{width:min(1100px,calc(100vw - 16px));padding:14px}.view .files{display:flex;gap:14px;overflow-x:auto;margin:12px 0;padding-bottom:6px}
.view figure{flex:none;max-width:100%;margin:0 auto;display:grid;gap:8px;justify-items:center}.view img{display:block;max-width:100%;max-height:62dvh;border-radius:8px;background:#0c0b0b;min-height:120px}
.copy{font:16px/1.6 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;background:#0c0b0b;border-radius:10px;padding:12px 14px;user-select:all}
.drop{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;padding:16px;border:2px dashed var(--line);border-radius:14px}.drop p{flex:1 1 260px}.drop.over{border-color:var(--acc);background:#2a1a10}
.up{position:fixed;right:16px;bottom:16px;z-index:2;width:min(420px,calc(100vw - 32px));max-height:60vh;overflow:auto;display:grid;gap:8px;padding:16px;border:1px solid var(--line);border-radius:14px;background:#262322;box-shadow:0 8px 30px rgba(0,0,0,.5)}
.up ul{margin:0;padding-left:18px;overflow-wrap:anywhere}.meter{height:8px;border-radius:9px;background:#0c0b0b;overflow:hidden}.meter i{display:block;height:100%;width:0;background:var(--acc)}
body:has(.up) main{padding-bottom:260px}body:has(.up) .bar:not([hidden]){z-index:3}
.shots .pic span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:3;max-width:calc(100vw - 32px);padding:10px 18px;border-radius:10px;background:var(--ink);color:var(--bg);font-weight:600}`

export const photosPage = (nonce) => `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#131211">
<title>Ảnh sự kiện</title><style>${CSS}</style></head><body><div id="app"></div><div id="toast" role="status" hidden></div>
<script nonce="${nonce}">(${client})()</script></body></html>`

/** Chạy trong trình duyệt. */
function client() {
  const KEY = 'anh'
  const store = (s) => {
    try {
      return s.getItem(KEY)
    } catch (e) {
      return null
    }
  }
  let token = store(sessionStorage) || store(localStorage) || ''
  let me = null
  let events = []
  /** Chỗ trống trên NAS còn dùng được để tải ảnh lên. */
  let room = 0
  /** Mỗi lần đổi màn hình thì tăng, để kết quả tải chậm của màn trước không chen vào. */
  let turn = 0
  const app = document.getElementById('app')

  /** Tạo phần tử: h('button', { class, onclick }, 'chữ', phần tử con...). Chữ luôn là chữ, không phải HTML. */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(props || {})) {
      if (v === false || v == null) continue
      if (k.startsWith('on')) el[k] = v
      else el.setAttribute(k, v === true ? '' : v)
    }
    el.append(...kids.flat().filter((x) => x != null && x !== false))
    return el
  }
  let hide = 0
  function toast(text) {
    const t = document.getElementById('toast')
    t.textContent = text
    t.hidden = false
    clearTimeout(hide)
    hide = setTimeout(() => (t.hidden = true), 4000)
  }
  const vn = (opts) => (t) => new Date(t).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', ...opts })
  const dateOf = vn({ day: '2-digit', month: '2-digit', year: 'numeric' })
  const timeOf = vn({ hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
  const size = (b) => (b >= 1e9 ? (b / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB')
  const titleOf = (e) => e.title || 'Sự kiện chưa đặt tên'
  const unit = (e) => (e.up ? ' ảnh' : ' lượt chụp')
  const gb = (b) => (b >= 1e12 ? (b / 1e12).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' TB' : Math.floor(b / 1e9) + ' GB')
  const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase()
  const label = (f) => (f.startsWith('goc.') ? 'ảnh gốc' : f === 'ronbooth.jpg' ? 'ảnh in' : f.endsWith('boomerang.gif') ? 'Boomerang' : f.endsWith('.gif') ? 'ảnh động' : 'ảnh ' + /\d+/.exec(f)[0])

  function forget() {
    token = ''
    for (const s of [sessionStorage, localStorage]) {
      try {
        s.removeItem(KEY)
      } catch (e) {
        /* trình duyệt chặn lưu */
      }
    }
  }
  async function call(name, body) {
    let r
    let j
    try {
      r = await fetch('/api/photos/' + name, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', authorization: 'Photos ' + token }, body: body ? JSON.stringify(body) : undefined })
      j = await r.json()
    } catch (e) {
      throw new Error('Không kết nối được máy chủ, hãy thử lại.')
    }
    if (r.status === 401 && name !== 'login') {
      forget()
      login(j.error)
    }
    // `stop`: gửi lại cũng vậy; `all`: các ảnh sau cũng sẽ lỗi như thế.
    if (!r.ok) throw Object.assign(new Error(j.error || 'Có lỗi, hãy thử lại.'), { stop: r.status < 500, all: [401, 403, 404, 507].includes(r.status) })
    return j
  }
  /** Chạy một việc khi bấm nút: khoá nút trong lúc chờ, lỗi thì báo. */
  const run = (fn) => async (ev) => {
    const b = ev && ev.currentTarget
    if (b) b.disabled = true
    try {
      await fn()
    } catch (e) {
      toast(e.message)
    }
    if (b) b.disabled = false
  }
  function dialog(cls, ...kids) {
    const d = h('dialog', { class: cls }, ...kids)
    d.onclose = () => d.remove()
    // Không trả về giá trị: onclick trả về false là trình duyệt bỏ luôn việc bấm nút, link bên trong.
    d.onclick = (e) => {
      if (e.target === d) d.close()
    }
    document.body.append(d)
    d.showModal()
    return d
  }
  const ask = (title, text, yes) =>
    new Promise((done) => {
      let ok = false
      const d = dialog('', h('div', { class: 'form' }, h('h2', {}, title), h('p', {}, text), h('div', { class: 'row' }, h('button', { class: 'pri', onclick: () => { ok = true; d.close() } }, yes), h('button', { onclick: () => d.close() }, 'Huỷ'))))
      d.addEventListener('close', () => done(ok))
    })

  // ---- Đăng nhập ----
  function login(error) {
    turn++
    document.querySelectorAll('dialog').forEach((d) => d.close())
    const name = h('input', { id: 'name', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true })
    const pw = h('input', { id: 'pw', type: 'password', autocomplete: 'current-password', required: true })
    const keep = h('input', { id: 'keep', type: 'checkbox' })
    const say = h('p', { class: 'bad', role: 'alert' }, error || '')
    const go = h('button', { class: 'pri' }, 'Đăng nhập')
    const form = h('form', {}, h('label', { class: 'f' }, 'Tên đăng nhập', name), h('label', { class: 'f' }, 'Mật khẩu', pw), h('label', { class: 'check' }, keep, 'Giữ đăng nhập trên máy này 30 ngày'), go, say)
    form.onsubmit = async (e) => {
      e.preventDefault()
      go.disabled = true
      say.textContent = ''
      try {
        token = (await call('login', { name: name.value, password: pw.value, keep: keep.checked })).token
        try {
          ;(keep.checked ? localStorage : sessionStorage).setItem(KEY, token)
        } catch (err) {
          /* không lưu được thì vẫn dùng tới khi đóng trang */
        }
        await start()
      } catch (err) {
        say.textContent = err.message
        go.disabled = false
      }
    }
    app.replaceChildren(h('div', { class: 'login' }, h('div', {}, h('h1', {}, 'Ảnh sự kiện'), h('p', { class: 'soft' }, 'Đăng nhập để xem và tải ảnh.')), form))
    name.focus()
  }
  async function start() {
    const r = await call('events')
    me = { owner: r.owner, edit: r.owner || r.staff, name: r.name }
    room = r.room
    events = r.events
    if (!me.edit && events.length === 1 && !location.hash) history.replaceState(null, '', '#e=' + events[0].id)
    route()
  }

  // ---- Khung chung ----
  function frame(tab) {
    const link = (hash, text) => h('button', { 'aria-current': tab === hash ? 'page' : null, onclick: () => (location.hash = hash) }, text)
    const many = me.edit || events.length > 1
    const main = h('main')
    app.replaceChildren(
      h('header', {}, h('b', {}, 'Ảnh ', h('i', {}, 'sự kiện')),
        many && h('nav', {}, link('ds', 'Sự kiện'), me.owner && link('khach', 'Tài khoản'), me.owner && link('rac', 'Thùng rác')),
        h('button', { class: 'out', onclick: async () => { if (up) up.close(); await call('logout', {}).catch(() => {}); forget(); history.replaceState(null, '', location.pathname); login() } }, 'Đăng xuất')),
      main
    )
    scrollTo(0, 0)
    return main
  }
  async function route() {
    if (!me) return
    turn++
    document.querySelectorAll('dialog').forEach((d) => d.close())
    const hash = location.hash.slice(1)
    if (hash.startsWith('e=')) return eventView(hash.slice(2))
    if (hash === 'khach' && me.owner) return accountsView()
    if (hash === 'rac' && me.owner) return trashView()
    return listView()
  }
  addEventListener('hashchange', route)

  // ---- Tải ảnh lên (sự kiện không có booth) ----
  const CHUNK = 8e6
  /** Hàng chờ sống qua lúc đổi màn hình trong trang; đóng trang rồi chọn lại các ảnh cũ thì tự tiếp tục. */
  let up = null
  let uploaded = () => {}
  addEventListener('beforeunload', (e) => {
    if (up && up.left()) e.preventDefault()
  })
  /** Giờ chụp ghi trong ảnh JPEG (giờ trên máy ảnh, coi là giờ Việt Nam); 0 nếu không có. */
  async function takenAt(file) {
    try {
      const v = new DataView(await file.slice(0, 262144).arrayBuffer())
      if (v.getUint16(0) !== 0xffd8) return 0
      for (let p = 2; p < v.byteLength - 10; p += 2 + v.getUint16(p + 2)) {
        const kind = v.getUint16(p)
        if (kind >> 8 !== 0xff || kind === 0xffda) return 0
        if (kind !== 0xffe1 || v.getUint32(p + 4) !== 0x45786966) continue
        const t = p + 10
        const le = v.getUint16(t) === 0x4949
        const find = (dir, tag) => {
          for (let i = 0, n = v.getUint16(dir, le); i < n; i++) if (v.getUint16(dir + 2 + i * 12, le) === tag) return v.getUint32(dir + 10 + i * 12, le)
          return 0
        }
        const ifd = t + v.getUint32(t + 4, le)
        const exif = find(ifd, 0x8769)
        const at = (exif && find(t + exif, 0x9003)) || find(ifd, 0x0132)
        if (!at) return 0
        let s = ''
        for (let i = 0; i < 19; i++) s += String.fromCharCode(v.getUint8(t + at + i))
        const m = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)$/.exec(s)
        return (m && Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + '+07:00')) || 0
      }
    } catch (e) {
      /* ảnh không có thông tin chụp, hoặc ghi lạ: dùng ngày của file */
    }
    return 0
  }
  /** Ảnh vừa để xem và ảnh nhỏ cho lưới, làm ngay trên máy người tải để NAS không phải xử lý ảnh. */
  async function shrink(file) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
      throw Object.assign(new Error('Không đọc được ảnh này.'), { stop: true })
    })
    const make = (side, quality) => {
      const k = Math.min(1, side / Math.max(bmp.width, bmp.height))
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(bmp.width * k))
      c.height = Math.max(1, Math.round(bmp.height * k))
      const g = c.getContext('2d')
      g.imageSmoothingQuality = 'high'
      g.fillStyle = '#fff'
      g.fillRect(0, 0, c.width, c.height)
      g.drawImage(bmp, 0, 0, c.width, c.height)
      return new Promise((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('Không tạo được ảnh xem trước.'))), 'image/jpeg', quality))
    }
    try {
      return { 'xem.jpg': await make(2048, 0.85), 'thumb.jpg': await make(480, 0.8) }
    } finally {
      bmp.close()
    }
  }
  function uploader(event, title) {
    const jobs = []
    const seen = new Set()
    const speed = []
    let stopped = false
    let busy = 0
    let dead = ''
    const text = h('strong', { role: 'status' })
    const more = h('span', { class: 'soft small' })
    const fill = h('i')
    const list = h('ul', { class: 'small bad', hidden: true })
    const retry = h('button', { hidden: true, onclick: () => { dead = ''; jobs.forEach((j) => j.state === 'bad' && Object.assign(j, { state: 'wait', tries: 0, sent: 0 })); pump() } }, 'Thử lại ảnh lỗi')
    const close = () => {
      stopped = true
      jobs.forEach((j) => j.abort && j.abort.abort())
      box.remove()
      up = null
    }
    const stop = h('button', { onclick: () => { close(); uploaded(event) } }, 'Dừng')
    const box = h('section', { class: 'up', 'aria-label': 'Tải ảnh lên' }, text, h('div', { class: 'meter' }, fill), more, list, h('div', { class: 'row' }, retry, stop))
    document.body.append(box)
    const left = () => jobs.some((j) => j.state === 'wait' || j.state === 'run')
    const count = (s) => jobs.filter((j) => j.state === s).length
    function draw() {
      const total = jobs.reduce((s, j) => s + j.file.size, 0)
      const sent = jobs.reduce((s, j) => s + (['done', 'old', 'trash', 'bad'].includes(j.state) ? j.file.size : j.sent), 0)
      const [bad, old, trash] = [count('bad'), count('old'), count('trash')]
      const ok = count('done')
      fill.style.width = (total ? (sent / total) * 100 : 0) + '%'
      const now = Date.now()
      while (speed.length > 1 && now - speed[0][0] > 20000) speed.shift()
      const rate = speed.length > 1 ? speed.reduce((s, x) => s + x[1], 0) / Math.max(1, (now - speed[0][0]) / 1000) : 0
      const wait = rate ? (total - sent) / rate : 0
      text.textContent = left() ? 'Đang tải lên ' + (ok + old + trash + bad) + '/' + jobs.length + ' ảnh' : bad ? 'Còn ' + bad + ' ảnh chưa tải lên được' : 'Đã tải lên xong ' + ok + ' ảnh'
      more.textContent = [title, left() && size(sent) + ' / ' + size(total), left() && wait > 0 && 'còn khoảng ' + Math.max(1, Math.ceil(wait / 60)) + ' phút', left() && 'đừng đóng trang này', old && old + ' ảnh đã có từ trước', trash && trash + ' ảnh đang nằm trong Thùng rác'].filter(Boolean).join(' · ')
      retry.hidden = !bad || left()
      stop.textContent = left() ? 'Dừng' : 'Đóng'
      list.hidden = !bad
      list.replaceChildren(...jobs.filter((j) => j.state === 'bad').slice(0, 5).map((j) => h('li', {}, j.file.name + ': ' + j.error)), ...(bad > 5 ? [h('li', {}, 'và ' + (bad - 5) + ' ảnh khác')] : []))
    }
    async function send(j, id, name, at, blob) {
      j.abort = new AbortController()
      // Mạng treo không báo lỗi: quá 3 phút cho một đoạn thì bỏ, gửi lại đoạn đó.
      const timer = setTimeout(() => j.abort.abort(), 180000)
      try {
        const r = await fetch('/api/photos/upload?event=' + event + '&id=' + id + '&file=' + name + '&at=' + at, { method: 'POST', headers: { authorization: 'Photos ' + token }, body: blob, signal: j.abort.signal })
        const out = await r.json()
        if (!r.ok) throw Object.assign(new Error(out.error || 'Có lỗi, hãy thử lại.'), { stop: r.status < 500 && ![409, 410].includes(r.status), all: [401, 404, 507].includes(r.status) })
        speed.push([Date.now(), blob.size])
        return out
      } finally {
        clearTimeout(timer)
      }
    }
    async function one(j) {
      const f = j.file
      const s = await call('upload-start', { event, name: f.name, size: f.size, modified: f.lastModified, at: (await takenAt(f)) || f.lastModified })
      if (s.state !== 'new') return void (j.state = s.state === 'trash' ? 'trash' : j.tries ? 'done' : 'old')
      if (!s.small) for (const [name, blob] of Object.entries(await shrink(f))) await send(j, s.id, name, 0, blob)
      j.sent = s.have
      for (;;) {
        if (stopped) return
        const r = await send(j, s.id, s.file, j.sent, f.slice(j.sent, j.sent + CHUNK))
        j.sent = r.have
        draw()
        if (r.done) return void (j.state = 'done')
      }
    }
    async function work(j) {
      j.state = 'run'
      busy++
      try {
        await one(j)
      } catch (e) {
        if (stopped) return
        if (e.all) dead = e.message
        if (dead || e.stop || ++j.tries >= 6) Object.assign(j, { state: 'bad', error: e instanceof TypeError || e.name === 'AbortError' ? 'mạng yếu' : e.message })
        else {
          await new Promise((r) => setTimeout(r, Math.min(20000, 1500 * 2 ** j.tries)))
          j.state = 'wait'
        }
      } finally {
        busy--
      }
      if (!stopped) pump()
    }
    let shown = 0
    function pump() {
      if (dead) jobs.forEach((j) => j.state === 'wait' && Object.assign(j, { state: 'bad', error: dead }))
      while (busy < 3) {
        const j = jobs.find((x) => x.state === 'wait')
        if (!j) break
        void work(j)
      }
      draw()
      if (!left() || Date.now() - shown > 8000) {
        shown = Date.now()
        uploaded(event)
      }
    }
    return {
      event,
      left,
      add(files) {
        const skip = files.filter((f) => !/\.(jpe?g|png)$/i.test(f.name))
        for (const f of files) {
          const key = [f.name, f.size, f.lastModified].join('|')
          if (skip.includes(f) || seen.has(key)) continue
          seen.add(key)
          jobs.push({ file: f, state: 'wait', tries: 0, sent: 0 })
        }
        if (skip.length) toast('Bỏ qua ' + skip.length + ' file không phải JPG hoặc PNG.')
        pump()
      },
      close
    }
  }
  function upload(ev, files) {
    if (!files.length) return
    if (up && up.event !== ev.id) {
      if (up.left()) return toast('Đang tải ảnh cho sự kiện khác, hãy đợi xong rồi tải tiếp.')
      up.close()
    }
    if (!up) up = uploader(ev.id, titleOf(ev))
    up.add(files)
  }
  /** Tạo sự kiện mới, hoặc đổi tên khi có `ev`. */
  function eventForm(ev, done) {
    const name = h('input', { id: 'et', maxlength: 150, required: true, value: ev ? ev.title : '', placeholder: 'Ví dụ: Cưới Lan & Minh 26/12' })
    const say = h('p', { class: 'bad', role: 'alert' })
    const save = h('button', { class: 'pri' }, ev ? 'Lưu' : 'Tạo sự kiện')
    const form = h('form', { class: 'form' }, h('h2', {}, ev ? 'Đổi tên sự kiện' : 'Tạo sự kiện mới'), !ev && h('p', { class: 'soft' }, 'Dành cho ảnh chụp thường, không qua booth. Tạo xong thì tải ảnh lên rồi gửi link cho khách.'), h('label', { class: 'f' }, 'Tên sự kiện', name), say, h('div', { class: 'row' }, save, h('button', { type: 'button', onclick: () => d.close() }, 'Huỷ')))
    form.onsubmit = async (e) => {
      e.preventDefault()
      save.disabled = true
      try {
        const r = await call('event', ev ? { action: 'rename', event: ev.id, title: name.value } : { action: 'create', title: name.value })
        d.close()
        await done(r)
      } catch (err) {
        say.textContent = err.message
        save.disabled = false
      }
    }
    const d = dialog('', form)
    name.focus()
  }

  /** Đổi mật khẩu để khách tải tất cả và xoá ảnh trong link album. */
  function lockForm(ev, done) {
    const pw = h('input', { id: 'lp', minlength: 6, maxlength: 100, required: true, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' })
    const say = h('p', { class: 'bad', role: 'alert' })
    const save = h('button', { class: 'pri' }, 'Lưu mật khẩu')
    const form = h('form', { class: 'form' }, h('h2', {}, 'Mật khẩu cho khách'), h('p', { class: 'soft' }, 'Khách mở link album, nhập mật khẩu này để tải tất cả hoặc xoá ảnh. Ảnh khách xoá nằm trong Thùng rác 30 ngày.'), h('label', { class: 'f' }, 'Mật khẩu mới, ít nhất 6 ký tự', pw), h('p', { class: 'soft small' }, 'Hãy ghi lại, vì sau khi lưu trang không hiện lại mật khẩu.'), say, h('div', { class: 'row' }, save, h('button', { type: 'button', onclick: () => d.close() }, 'Huỷ')))
    form.onsubmit = async (e) => {
      e.preventDefault()
      save.disabled = true
      try {
        await call('password', { event: ev.id, password: pw.value })
        d.close()
        toast('Đã đổi mật khẩu.')
        await done()
      } catch (err) {
        say.textContent = err.message
        save.disabled = false
      }
    }
    const d = dialog('', form)
    pw.focus()
  }

  // ---- Danh sách sự kiện ----
  async function listView() {
    const mine = turn
    const main = frame('ds')
    const grid = h('div', { class: 'events' })
    const q = h('input', { id: 'q', type: 'search', placeholder: 'Tìm tên sự kiện', 'aria-label': 'Tìm tên sự kiện' })
    const booth = h('select', { id: 'booth', 'aria-label': 'Lọc theo booth' })
    const total = h('p', { class: 'soft', role: 'status' })
    const draw = () => {
      const list = events.filter((e) => plain(titleOf(e)).includes(plain(q.value.trim())) && (!booth.value || e.booth === booth.value))
      total.textContent = events.length ? list.length + ' sự kiện · ' + [[' lượt chụp', false], [' ảnh tải lên', true]].map(([t, u]) => [list.reduce((s, e) => s + (e.up === u ? e.count : 0), 0), t]).filter(([n]) => n).map(([n, t]) => n.toLocaleString('vi-VN') + t).join(', ') : ''
      grid.replaceChildren(...list.map((e) => {
        const [a, b] = [e.first && dateOf(e.first), e.last && dateOf(e.last)]
        return h('div', { class: 'card' }, h('button', { class: 'event', onclick: () => (location.hash = 'e=' + e.id) },
          e.cover ? h('img', { src: '/a/' + e.cover.id + '/' + e.cover.pic, alt: '', loading: 'lazy' }) : h('span', { class: 'none' }, 'Chưa có ảnh'),
          h('div', {}, h('strong', {}, titleOf(e)), h('span', { class: 'soft small' }, e.count + unit(e) + (b ? ' · ' + (a === b ? b : a + ' đến ' + b) : '')), e.booth && h('span', { class: 'soft small' }, h('br'), e.booth))),
          h('button', { 'aria-label': 'Chép link album ' + titleOf(e), onclick: () => copyLink(e) }, 'Chép link album'))
      }))
      if (!list.length) grid.append(h('p', { class: 'soft' }, events.length ? 'Không có sự kiện nào khớp.' : me.edit ? 'Chưa có sự kiện nào. Bấm "Tạo sự kiện mới" để tải ảnh lên.' : 'Tài khoản này chưa có sự kiện nào. Hãy liên hệ người tổ chức.'))
    }
    const booths = () => {
      const now = booth.value
      booth.replaceChildren(h('option', { value: '' }, 'Tất cả'), ...[...new Set(events.map((e) => e.booth).filter(Boolean))].sort().map((b) => h('option', { value: b }, b)))
      booth.value = now
    }
    q.oninput = booth.onchange = draw
    main.append(h('h1', {}, 'Sự kiện'), h('div', { class: 'row' }, h('div', { class: 'grow' }, q), me.owner && booth, me.edit && h('button', { class: 'pri', onclick: () => eventForm(null, (r) => (location.hash = 'e=' + r.id)) }, 'Tạo sự kiện mới')), total, grid)
    booths()
    draw()
    try {
      const r = await call('events')
      if (mine !== turn) return
      events = r.events
      room = r.room
      booths()
      draw()
    } catch (e) {
      toast(e.message)
    }
  }

  // ---- Một sự kiện ----
  async function eventView(id) {
    const mine = turn
    const main = frame('')
    const picked = new Set()
    /** Đang chọn ảnh: bấm vào ảnh là chọn hoặc bỏ chọn, không mở xem. */
    let choosing = false
    let day = ''
    let ev = null
    let items = []
    let ids = []
    const grid = h('ul', { class: 'shots' })
    const days = h('div', { class: 'days', role: 'group', 'aria-label': 'Lọc theo ngày' })
    const more = h('button', { hidden: true }, 'Xem thêm')
    const title = h('h1', {}, 'Đang tải…')
    const meta = h('p', { class: 'soft' })
    const acts = h('div', { class: 'row' })
    const bar = h('div', { class: 'bar', hidden: true })
    const empty = h('p', { class: 'soft', hidden: true })
    const start = h('button', { 'data-need': true, hidden: true }, 'Chọn ảnh')
    const pick = h('input', { type: 'file', id: 'files', multiple: true, accept: 'image/jpeg,image/png', hidden: true })
    pick.onchange = () => { upload(ev, [...pick.files]); pick.value = '' }
    const own = h('div', { class: 'drop', hidden: true })
    const lock = h('p', { class: 'soft small', hidden: true })
    const face = h('div', { class: 'item', hidden: true })
    const canDrop = (e) => ev && ev.up && me.edit && [...e.dataTransfer.types].includes('Files')
    main.ondragover = (e) => { if (canDrop(e)) { e.preventDefault(); own.classList.add('over') } }
    main.ondragleave = (e) => { if (!main.contains(e.relatedTarget)) own.classList.remove('over') }
    main.ondrop = (e) => { if (canDrop(e)) { e.preventDefault(); own.classList.remove('over'); upload(ev, [...e.dataTransfer.files]) } }
    main.append(h('div', {}, title, meta), acts, own, lock, face, days, grid, empty, more, bar)
    let again = 0
    /** Tìm theo khuôn mặt: mọi người dùng được khi đang bật, chỉ tài khoản chính bật tắt được. */
    const drawFaces = (f) => {
      clearTimeout(again)
      face.hidden = !(f.on || me.owner)
      if (face.hidden) return
      const busy = f.on && f.done < f.total
      const text = !f.on ? 'Đang tắt. Khi bật, khách mở link album, gửi một ảnh selfie là thấy các ảnh có mặt mình.' : (busy ? 'Đã quét ' + f.done + '/' + f.total + unit(ev) + ', tự chạy ở nền.' : 'Đã quét xong ' + f.total + unit(ev) + '. Có ảnh mới thì tự quét thêm.') + ' Dữ liệu khuôn mặt tự xoá ngày ' + dateOf(f.until) + '.'
      face.replaceChildren(h('div', {}, h('strong', {}, 'Tìm ảnh theo khuôn mặt'), h('p', { class: 'soft small', role: 'status' }, text), f.trouble && me.owner && h('p', { class: 'bad small' }, f.trouble)),
        ...[f.on && h('a', { class: 'btn', href: ev.link + '#mat', target: '_blank', rel: 'noopener' }, 'Tìm bằng selfie'),
          me.owner && f.on && h('button', { class: 'bad', onclick: run(async () => { if (await ask('Tắt tìm theo khuôn mặt?', 'Dữ liệu khuôn mặt của sự kiện này sẽ bị xoá ngay. Ảnh vẫn còn nguyên.', 'Tắt và xoá dữ liệu')) { await call('faces', { event: id, on: false }); await load(true) } }) }, 'Tắt'),
          me.owner && !f.on && h('button', { onclick: faceForm }, 'Bật')].filter(Boolean))
      if (busy) again = setTimeout(async () => { if (mine === turn) try { drawFaces((await call('shots', { event: id, skip: 1e9 })).faces) } catch (e) { /* lần tải sau vẽ lại */ } }, 5000)
    }
    function faceForm() {
      const yes = h('input', { id: 'fy', type: 'checkbox', required: true })
      const say = h('p', { class: 'bad', role: 'alert' })
      const form = h('form', { class: 'form' }, h('h2', {}, 'Bật tìm ảnh theo khuôn mặt'),
        h('p', {}, 'Máy chủ sẽ quét khuôn mặt của mọi người trong ảnh của sự kiện này. Đây là dữ liệu cá nhân nhạy cảm, pháp luật yêu cầu người trong ảnh phải được báo và đồng ý.'),
        h('p', { class: 'soft small' }, 'Ảnh được quét ngay trên NAS, không gửi ra ngoài. Dữ liệu khuôn mặt mất theo khi bạn xoá ảnh, tắt tính năng này, hoặc sau 30 ngày.'),
        h('label', { class: 'check' }, yes, 'Khách trong ảnh đã được báo và đồng ý, trẻ em thì cha mẹ đồng ý.'), say,
        h('div', { class: 'row' }, h('button', { class: 'pri' }, 'Bật và quét ảnh'), h('button', { type: 'button', onclick: () => d.close() }, 'Huỷ')))
      form.onsubmit = async (e) => {
        e.preventDefault()
        try {
          await call('faces', { event: id, on: true, agreed: yes.checked })
          d.close()
          await load(true)
        } catch (err) {
          say.textContent = err.message
        }
      }
      const d = dialog('', form)
    }
    /** Ô tải ảnh lên và các nút chỉ có ở sự kiện tự tạo. */
    const drawOwn = () => {
      own.hidden = lock.hidden = !(ev.up && me.edit)
      lock.textContent = ev.lock === 'off' ? 'Khách chỉ xem và lưu từng ảnh, chưa được tải tất cả hay xoá. Đặt mật khẩu để mở lại.' : 'Trong link album, khách nhập mật khẩu để tải tất cả hoặc xoá ảnh. ' + (ev.lock === 'default' ? 'Mật khẩu đang là 123456, ai có link cũng dễ đoán ra. Hãy đổi nếu link được gửi cho nhiều người.' : 'Mật khẩu đã được đổi, không còn là 123456.')
      if (own.hidden || own.childElementCount) return
      own.append(pick, h('button', { class: 'pri', onclick: () => pick.click() }, 'Tải ảnh lên'), h('p', { class: 'soft small' }, 'Hoặc kéo thả ảnh JPG, PNG vào trang này. Giữ nguyên file gốc. NAS còn chỗ cho ' + gb(room) + '.'),
        h('button', { onclick: () => lockForm(ev, () => load(true)) }, 'Mật khẩu cho khách'),
        h('button', { onclick: () => eventForm(ev, () => load(true)) }, 'Đổi tên'),
        h('button', { class: 'bad', onclick: run(async () => { if (await ask('Xoá sự kiện này?', 'Chỉ xoá được khi sự kiện đã hết ảnh. Link album sẽ không mở được nữa.', 'Xoá sự kiện')) { await call('event', { action: 'remove', event: id }); location.hash = 'ds' } }) }, 'Xoá sự kiện'))
    }
    // Có ảnh mới tải lên: vẽ lại, trừ khi đang chọn ảnh hoặc đang cuộn xem trang sau.
    uploaded = (event) => { if (mine === turn && event === id && !choosing && items.length <= 120) load(true).catch(() => {}) }

    const mark = () => {
      for (const li of grid.children) {
        const on = picked.has(li.dataset.id)
        li.classList.toggle('on', on)
        li.querySelector('input').checked = on
        if (choosing) li.querySelector('.pic').setAttribute('aria-pressed', String(on))
        else li.querySelector('.pic').removeAttribute('aria-pressed')
      }
      grid.classList.toggle('choosing', choosing)
      start.textContent = choosing ? 'Thôi chọn' : 'Chọn ảnh'
      bar.hidden = !choosing
      bar.querySelector('strong').textContent = picked.size ? 'Đã chọn ' + picked.size + (ev && ev.up ? ' ảnh' : ' lượt') : 'Bấm vào ảnh để chọn, bấm lần nữa để bỏ chọn'
      bar.querySelectorAll('[data-some]').forEach((b) => (b.disabled = !picked.size))
    }
    const tile = (x) => {
      const box = h('input', { type: 'checkbox', 'aria-label': 'Chọn lượt chụp lúc ' + timeOf(x.at) })
      box.onchange = () => {
        if (box.checked) picked.add(x.id)
        else picked.delete(x.id)
        choosing = true
        mark()
      }
      return h('li', { 'data-id': x.id },
        h('button', { class: 'pic', onclick: () => (choosing ? box.click() : look(x)) }, h('img', { src: '/a/' + x.id + '/' + x.pic, alt: 'Ảnh chụp lúc ' + timeOf(x.at), loading: 'lazy' }), h('span', {}, x.name || timeOf(x.at))),
        h('label', {}, h('span', {}, box)))
    }
    async function load(reset) {
      const r = await call('shots', { event: id, day, skip: reset ? 0 : items.length })
      if (mine !== turn) return
      ev = r.event
      if (day && !r.total) {
        day = ''
        return load(true)
      }
      items = reset ? r.items : [...items, ...r.items.filter((x) => !items.some((y) => y.id === x.id))]
      ids = r.ids
      title.textContent = titleOf(ev)
      meta.textContent = [ev.count + unit(ev), ev.booth].filter(Boolean).join(' · ')
      drawOwn()
      drawFaces(r.faces)
      const chip = (value, text) => h('button', { 'aria-pressed': String(day === value), onclick: run(async () => { day = value; picked.clear(); await load(true) }) }, text)
      days.hidden = r.days.length < 2
      days.replaceChildren(chip('', 'Tất cả'), ...r.days.map((d) => chip(d.day, d.day.split('-').reverse().slice(0, 2).join('/') + ' (' + d.count + ')')))
      if (reset) grid.replaceChildren()
      grid.append(...items.slice(grid.children.length).map(tile))
      more.hidden = items.length >= r.total
      empty.hidden = r.total > 0
      empty.textContent = 'Chưa có ảnh nào trong sự kiện này.'
      acts.querySelectorAll('[data-need]').forEach((b) => (b.hidden = !r.total))
      mark()
    }
    async function remove(list) {
      if (!(await ask('Xoá ' + list.length + unit(ev) + '?', 'Khách sẽ không mở được ảnh này nữa' + (ev.up ? '' : ', kể cả bằng mã QR đã phát') + '. Ảnh nằm trong Thùng rác 30 ngày, ' + (me.owner ? 'lấy lại được trong thời gian đó.' : 'tài khoản chính lấy lại được trong thời gian đó.') + (ev.up ? '' : ' Ảnh trên máy booth vẫn còn.'), 'Xoá'))) return false
      const r = await call('trash', { event: id, ids: list })
      list.forEach((x) => picked.delete(x))
      if (!picked.size) choosing = false
      toast('Đã chuyển ' + r.count + unit(ev) + ' vào Thùng rác.')
      await load(true)
      return true
    }
    function look(x) {
      const body = h('div')
      const d = dialog('view', body)
      const show = () => {
        const i = items.findIndex((y) => y.id === x.id)
        const step = (n) => { x = items[i + n]; show() }
        body.replaceChildren(
          h('div', { class: 'row' }, h('strong', { class: 'grow' }, x.name ? x.name + ' · ' + timeOf(x.at) : timeOf(x.at)), h('button', { disabled: i < 1, onclick: () => step(-1) }, 'Trước'), h('button', { disabled: i >= items.length - 1, onclick: () => step(1) }, 'Sau'), h('button', { onclick: () => d.close() }, 'Đóng')),
          h('div', { class: 'files' }, x.files.map((f) => {
            const src = '/a/' + x.id + '/' + f
            return h('figure', {}, h('img', { src: x.view ? '/a/' + x.id + '/' + x.view : src, alt: x.name || label(f) }), h('a', { class: 'btn', href: src + '?dl=1' }, 'Tải ' + label(f) + (x.size ? ' (' + size(x.size) + ')' : '')))
          })),
          h('div', { class: 'row' }, !x.name && h('button', { onclick: run(() => pack([x.id])) }, 'Tải cả lượt'), h('a', { class: 'btn', href: '/a/' + x.id, target: '_blank', rel: 'noopener' }, 'Lưu vào điện thoại'), me.edit && h('button', { class: 'bad', onclick: run(async () => { if (await remove([x.id])) d.close() }) }, x.name ? 'Xoá ảnh này' : 'Xoá lượt này')))
      }
      d.onkeydown = (e) => {
        const i = items.findIndex((y) => y.id === x.id) + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0)
        if (items[i] && items[i] !== x) { x = items[i]; show() }
      }
      show()
    }
    async function pack(list) {
      const r = await call('zip', { event: id, ids: list })
      const link = (i) => '/anh/zip?k=' + r.key + '&p=' + (i + 1)
      if (r.parts.length === 1) {
        h('a', { href: link(0) }).click()
        return toast('Đang tải ' + size(r.parts[0].size) + '…')
      }
      dialog('', h('div', { class: 'form' }, h('h2', {}, 'Tải ' + r.parts.reduce((s, p) => s + p.shots, 0) + unit(ev)), h('p', { class: 'soft' }, 'Ảnh được chia thành ' + r.parts.length + ' phần. Phần nào lỗi thì chỉ cần tải lại phần đó. Nên tải bằng máy tính.'),
        ...r.parts.map((p, i) => h('a', { class: 'btn', href: link(i) }, 'Tải phần ' + (i + 1) + ' (' + p.shots + (ev.up ? ' ảnh, ' : ' lượt, ') + size(p.size) + ')'))))
    }
    more.onclick = run(() => load(false))
    const quit = () => { choosing = false; picked.clear(); mark() }
    start.onclick = () => { if (choosing) quit(); else { choosing = true; mark() } }
    bar.append(...[h('strong'), h('button', { class: 'pri', 'data-some': true, onclick: run(() => pack([...picked])) }, 'Tải về'), me.edit && h('button', { class: 'bad', 'data-some': true, onclick: run(() => remove([...picked])) }, 'Xoá'), h('button', { onclick: () => { ids.forEach((x) => picked.add(x)); mark() } }, 'Chọn tất cả'), h('button', { 'data-some': true, onclick: () => { picked.clear(); mark() } }, 'Bỏ chọn hết'), h('button', { onclick: quit }, 'Xong')].filter(Boolean))
    acts.append(h('button', { class: 'pri', 'data-need': true, hidden: true, onclick: run(() => pack()) }, 'Tải tất cả ảnh'), start)
    if (me.owner) acts.append(h('button', { onclick: () => accountForm({ events: [id] }) }, 'Tạo tài khoản khách'))
    acts.append(h('button', { onclick: () => ev && copyLink(ev) }, 'Chép link album'))
    try {
      await load(true)
    } catch (e) {
      if (mine !== turn) return
      title.textContent = 'Không mở được sự kiện'
      meta.textContent = e.message
      acts.replaceChildren()
    }
  }
  /** Link xem cả album, không cần đăng nhập. */
  const copyLink = (e) => copy(new URL(e.link, location.origin).href, 'Đã chép link. Ai có link đều xem được album này.')
  async function copy(text, done) {
    try {
      await navigator.clipboard.writeText(text)
      toast(done)
    } catch (e) {
      dialog('', h('div', { class: 'form' }, h('h2', {}, 'Chép đoạn này'), h('div', { class: 'copy' }, text)))
    }
  }

  // ---- Tài khoản khách ----
  const randomPw = () => Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 31]).join('')
  /** a.name có sẵn là sửa tài khoản đó, không thì tạo mới. */
  function accountForm(a) {
    const staff = h('input', { type: 'checkbox', id: 'as' })
    staff.checked = a.staff === true
    staff.onchange = () => (shows.hidden = staff.checked)
    const first = events.find((e) => a.events.includes(e.id))
    const guess = first ? plain(titleOf(first)).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '') : ''
    const name = h('input', { id: 'an', value: a.name || guess, autocapitalize: 'none', spellcheck: 'false', autocomplete: 'off', disabled: Boolean(a.name), required: true })
    const pw = h('input', { id: 'ap', value: a.name ? '' : randomPw(), autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: a.name ? 'Để trống là giữ mật khẩu cũ' : '' })
    const boxes = events.map((e) => [e.id, h('input', { type: 'checkbox' }), e])
    for (const [id, box] of boxes) box.checked = a.events.includes(id)
    const say = h('p', { class: 'bad', role: 'alert' })
    const save = h('button', { class: 'pri' }, a.name ? 'Lưu' : 'Tạo tài khoản')
    const shows = h('div', { class: 'form', hidden: a.staff === true }, h('strong', {}, 'Sự kiện được xem'), h('div', { class: 'pick' }, boxes.map(([, box, e]) => h('label', { class: 'check' }, box, h('span', {}, titleOf(e), h('span', { class: 'soft small' }, ' · ' + e.booth + (e.last ? ' · ' + dateOf(e.last) : '')))))))
    const form = h('form', { class: 'form' }, h('h2', {}, a.name ? 'Sửa tài khoản ' + a.name : 'Tạo tài khoản'),
      !a.staff && h('p', { class: 'soft' }, 'Khách chỉ xem và tải ảnh của sự kiện bạn chọn, không xoá được ảnh.'),
      h('label', { class: 'f' }, 'Tên đăng nhập', name), h('label', { class: 'f' }, a.name ? 'Mật khẩu mới' : 'Mật khẩu', pw),
      !a.name && h('label', { class: 'check' }, staff, h('span', {}, 'Đây là nhân viên', h('span', { class: 'soft small' }, ' · tự tạo sự kiện, tải lên và xoá ảnh chụp thường; không thấy ảnh booth'))),
      shows,
      say, h('div', { class: 'row' }, save, h('button', { type: 'button', onclick: () => d.close() }, 'Huỷ')))
    form.onsubmit = async (ev) => {
      ev.preventDefault()
      save.disabled = true
      say.textContent = ''
      try {
        const login = name.value.trim().toLowerCase()
        await call('accounts', { action: a.name ? 'update' : 'create', name: login, password: pw.value, staff: staff.checked, events: boxes.filter(([, b]) => b.checked).map(([id]) => id) })
        d.close()
        if (pw.value) handOver(login, pw.value, staff.checked)
        else toast('Đã lưu.')
        if (location.hash === '#khach') redraw()
      } catch (e) {
        say.textContent = e.message
        save.disabled = false
      }
    }
    const d = dialog('', form)
  }
  /** Vẽ lại danh sách mà không đóng hộp thoại đang mở. */
  let redraw = () => {}
  function handOver(name, password, staff) {
    // Có tên miền riêng cho khách thì gửi địa chỉ đó, không gửi địa chỉ máy chủ.
    const site = new URL(events[0] ? events[0].link : '/', location.origin).origin
    const text = (staff ? 'Trang tải ảnh sự kiện: ' : 'Xem ảnh sự kiện: ') + site + '/anh\nTên đăng nhập: ' + name + '\nMật khẩu: ' + password
    dialog('', h('div', { class: 'form' }, h('h2', {}, staff ? 'Gửi cho nhân viên' : 'Gửi cho khách'), h('p', { class: 'soft' }, 'Mật khẩu chỉ hiện một lần. Quên thì đặt mật khẩu mới ở mục Tài khoản.'), h('div', { class: 'copy' }, text), h('button', { class: 'pri', onclick: () => copy(text, 'Đã chép.') }, 'Chép để gửi')))
  }
  async function accountsView() {
    const mine = turn
    const main = frame('khach')
    const list = h('div', { class: 'list' })
    main.append(h('h1', {}, 'Tài khoản'), h('p', { class: 'soft' }, 'Khách chỉ xem và tải ảnh của sự kiện bạn chọn. Nhân viên tự tạo sự kiện và tải ảnh chụp thường lên.'), h('div', { class: 'row' }, h('button', { class: 'pri', onclick: () => accountForm({ events: [] }) }, 'Tạo tài khoản')), list)
    redraw = async () => {
      try {
        const r = await call('accounts')
        if (mine !== turn) return
        list.replaceChildren(...r.accounts.map((a) => h('div', { class: 'item' },
          h('div', {}, h('strong', {}, a.name), h('div', { class: 'soft small' }, a.staff ? 'Nhân viên' : 'Khách · ' + (a.events.map((e) => titleOf(e)).join(', ') || 'không còn sự kiện nào')), h('div', { class: 'soft small' }, a.lastLogin ? 'Đăng nhập gần nhất ' + timeOf(a.lastLogin) : 'Chưa đăng nhập lần nào')),
          h('button', { onclick: () => accountForm({ name: a.name, staff: a.staff, events: a.events.map((e) => e.id) }) }, 'Sửa'),
          h('button', { class: 'bad', onclick: run(async () => { if (await ask('Xoá tài khoản ' + a.name + '?', 'Người này sẽ không đăng nhập được nữa. Ảnh không bị xoá.', 'Xoá tài khoản')) { await call('accounts', { action: 'remove', name: a.name }); await redraw() } }) }, 'Xoá'))))
        if (!r.accounts.length) list.append(h('p', { class: 'soft' }, 'Chưa có tài khoản nào.'))
      } catch (e) {
        toast(e.message)
      }
    }
    await redraw()
  }

  // ---- Thùng rác ----
  async function trashView() {
    const mine = turn
    const main = frame('rac')
    const list = h('ul', { class: 'shots' })
    const say = h('p', { class: 'soft' }, 'Đang tải…')
    const acts = h('div', { class: 'row' })
    main.append(h('h1', {}, 'Thùng rác'), say, acts, list)
    // Ảnh trong Thùng rác chỉ mở được khi có phiên đăng nhập, nên phải tải bằng fetch, và chỉ tải khi cuộn tới.
    const see = new IntersectionObserver((all) => {
      for (const x of all) {
        if (!x.isIntersecting) continue
        see.unobserve(x.target)
        fetch('/api/photos/trash-pic?id=' + x.target.dataset.id, { headers: { authorization: 'Photos ' + token } }).then((r) => (r.ok ? r.blob() : null)).then((b) => {
          if (!b) return
          x.target.onload = () => URL.revokeObjectURL(x.target.src)
          x.target.src = URL.createObjectURL(b)
        }).catch(() => {})
      }
    }, { rootMargin: '300px' })
    const purge = async (ids) => {
      if (!(await ask('Xoá hẳn ' + ids.length + ' mục?', 'Ảnh mất khỏi máy chủ ngay và không lấy lại được.', 'Xoá hẳn'))) return
      await call('purge', { ids })
      await draw()
    }
    const back = async (ids) => {
      const r = await call('restore', { ids })
      toast('Đã lấy lại ' + r.count + ' mục.')
      await draw()
    }
    async function draw() {
      const { items } = await call('trash')
      if (mine !== turn) return
      const all = items.map((x) => x.id)
      say.textContent = items.length ? items.length + ' mục. Ảnh tự xoá hẳn sau 30 ngày kể từ lúc bỏ vào đây.' : 'Thùng rác trống.'
      acts.replaceChildren(...(items.length ? [h('button', { onclick: run(() => back(all)) }, 'Lấy lại tất cả'), h('button', { class: 'bad', onclick: run(() => purge(all)) }, 'Dọn sạch Thùng rác')] : []))
      list.replaceChildren(...items.map((x) => {
        const img = h('img', { alt: 'Ảnh chụp lúc ' + timeOf(x.at), 'data-id': x.id })
        see.observe(img)
        return h('li', {}, img, h('p', { class: 'small' }, x.title || 'Sự kiện chưa đặt tên'), h('p', { class: 'soft small' }, (x.by ? 'Khách xoá · ' : '') + 'Xoá hẳn ngày ' + dateOf(x.until)), h('div', { class: 'row' }, h('button', { onclick: run(() => back([x.id])) }, 'Lấy lại'), h('button', { class: 'bad', onclick: run(() => purge([x.id])) }, 'Xoá hẳn')))
      }))
    }
    await run(draw)()
  }

  if (token) start().catch((e) => { if (token) login(e.message) })
  else login()
}
