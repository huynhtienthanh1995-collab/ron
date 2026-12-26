// Mục "Booth từ xa" của trang quản lý: chạy trong trình duyệt, dùng chung esc() và call() với admin-page.mjs.
export const boothsCss = `
nav.tabs{display:flex;flex-wrap:wrap;gap:8px;padding:12px 24px 0}nav.tabs button.on{background:var(--acc);border-color:var(--acc);font-weight:600}
.booth{background:var(--panel);border-radius:12px;margin-bottom:12px;max-width:1080px}
.booth summary{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;padding:14px 16px;cursor:pointer;list-style:none}
.booth summary::-webkit-details-marker{display:none}.booth summary b{font-size:16px}.booth summary .grow{flex:1;min-width:120px}
.booth .in{padding:4px 16px 16px;display:flex;flex-direction:column;gap:18px}
.booth h3{font-size:14px;margin:0 0 8px}.booth .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
[data-printers]{margin-top:10px}.booth .prn{border-top:1px solid var(--line);padding:10px 0;display:grid;grid-template-columns:minmax(150px,1fr) minmax(200px,1.4fr) minmax(0,2.6fr);gap:10px 16px;align-items:center}
.booth .prn select{width:100%}.booth .adj{display:flex;flex-wrap:wrap;gap:8px;align-items:end}.booth .adj label{font-size:12px;color:var(--muted);display:flex;flex-direction:column;gap:3px}
.booth .adj input{width:76px}.booth button:disabled,.booth select:disabled,.booth input:disabled{opacity:.45;cursor:default}
.booth .bad{color:#ff8a8a}.booth .good{color:#5fe39a}.booth .log div{padding:4px 0;overflow-wrap:anywhere}
@media(max-width:760px){.booth .prn{grid-template-columns:1fr}main{padding:16px 12px}nav.tabs{padding:12px 12px 0}}
`

export const boothsJs = String.raw`
const PAPER = { '4x6': ['Máy in chính', 'Khung 4x6'], '2x6': ['Máy in thứ 2', 'Khung dải 2x6 (cắt đôi)'], '5x7': ['Máy in khổ 5x7', 'Khung 5x7'], '6x8': ['Máy in khổ 6x8', 'Khung 6x8'], A4: ['Máy in khổ A4', 'Khung A4 (in báo)'] }
const CAM = { webcam: 'Webcam / thẻ HDMI', canon: 'Canon qua USB', sony: 'Sony qua USB', lumix: 'Lumix qua USB (Windows)', gphoto2: 'gphoto2 (Mac)' }
const CMD = {
  'printer.enable': a => a.enabled ? 'Bật in ảnh' : 'Tắt in ảnh',
  'printer.select': a => 'Đổi ' + PAPER[a.paper][0].toLowerCase(),
  'printer.adjust': a => 'Căn chỉnh khổ ' + a.paper,
  'printer.test': a => 'In thử khổ ' + a.paper,
  'camera.reconnect': () => 'Kết nối lại máy ảnh',
  'camera.driver': a => 'Đổi nguồn ảnh sang ' + CAM[a.driver],
  'app.update': () => 'Cập nhật app',
  'app.restart': () => 'Mở lại app',
  'live.start': () => 'Xem hình trực tiếp',
  'remote.allow': a => (a.on ? 'Bật ' : 'Tắt ') + ALLOW[a.what],
  'camera.set': () => 'Chỉnh máy ảnh',
  'printer.size': () => 'Đổi khổ giấy',
  'settings.save': () => 'Cài đặt',
  'event.select': () => 'Đổi sự kiện', 'event.templates': () => 'Chọn khung cho sự kiện', 'event.save': () => 'Sửa sự kiện', 'event.image': () => 'Ảnh của sự kiện', 'event.resetPrint': () => 'Đặt lại số in', 'event.remove': () => 'Xoá sự kiện',
  'template.save': () => 'Sửa khung', 'template.overlay': () => 'Ảnh khung', 'template.remove': () => 'Xoá khung',
  'album.list': () => 'Xem album', 'album.remove': () => 'Xoá ảnh'
}
const ALLOW = { enabled: 'hỗ trợ từ xa', photos: 'xem ảnh từ xa', live: 'xem hình trực tiếp' }
const ADJ = [['scale', 'Phóng (%)', 85, 110, 0.5], ['x', 'Phải (mm)', -8, 8, 0.25], ['y', 'Xuống (mm)', -8, 8, 0.25], ['gap', 'Tách dải (mm)', -4, 8, 0.25]]
const STATE = { queued: 'Đang chờ booth nhận…', sent: 'Booth đang làm…' }
const clock = t => new Date(t).toLocaleTimeString('vi-VN')
const when = t => new Date(t).toLocaleString('vi-VN')
let boothTimer = null
function stopBooths() { clearInterval(boothTimer); boothTimer = null }

async function send(b, type, args) {
  try { await call('POST', '/api/admin/booth-command', { email: b.email, machine: b.machine, type, args: args || {} }) } catch { return }
  refreshBooths()
}

/** Khách đang chụp thì hỏi lại, vì đụng máy ảnh sẽ đưa màn hình về màn chào. */
function cameraOk(b) {
  return !b.status.busy || confirm('Khách đang ở màn chụp. Làm bây giờ sẽ huỷ lượt chụp đó và quay về màn chào. Vẫn làm?')
}

function summaryHtml(b) {
  const s = b.status, warn = []
  if (b.online && !s.camera.connected) warn.push('Chưa có máy ảnh')
  if (b.online && !s.printEnabled) warn.push('Đang tắt in')
  if (b.online && s.printLimit > 0 && s.printCount >= s.printLimit) warn.push('Hết lượt in')
  if (b.preset && ['waiting', 'running'].includes(b.preset.state)) warn.push('Có cài đặt đang chờ')
  return '<span class="tag ' + (b.online ? 'lic' : 'off') + '">' + (b.online ? 'Đang kết nối' : 'Mất kết nối') + '</span><b>' + esc(s.name || b.machine) + '</b><button class="small" data-rename>Đổi tên</button>'
    + '<span class="small grow">' + (b.org && !COMPANY ? '<span class="tag trial">' + esc(b.org) + '</span> ' : '') + esc(b.owner || b.email) + (s.event ? ' · ' + esc(s.event) : '') + '</span>'
    + warn.map(w => '<span class="tag trial">' + w + '</span>').join('')
    + '<span class="small">' + (b.online ? 'v' + esc(s.version) : 'Lần cuối ' + when(b.seen)) + '</span>'
}

function infoHtml(b) {
  const s = b.status, up = s.update
  const upText = up.state === 'downloading' ? (up.progress >= 1 ? 'Đã tải xong, chờ khách chụp xong để cài' : 'Đang tải ' + Math.round(up.progress * 100) + '%') : up.state === 'installing' ? 'Đang cài, app sẽ tự mở lại' : up.state === 'available' ? 'Có bản mới ' + esc(up.latest) : up.state === 'none' ? 'Bản mới nhất' : ''
  return (b.label && b.host ? '<div>Tên máy tính: ' + esc(b.host) + '</div>' : '') + '<div>Phiên bản <b>' + esc(s.version) + '</b> (' + (s.platform === 'win32' ? 'Windows' : s.platform === 'darwin' ? 'Mac' : esc(s.platform)) + ')' + (upText ? ' · ' + upText : '') + (up.error ? ' · <span class="bad">' + esc(up.error) + '</span>' : '') + '</div>'
    + '<div>Đã in <b>' + s.printCount + '</b> tờ' + (s.printLimit > 0 ? ' / ' + s.printLimit : '') + ' · ' + (s.busy ? '<b>Khách đang ở màn chụp</b>' : 'Đang rảnh') + '</div>'
    + s.errors.map(e => '<div class="small bad">' + when(e.at) + ' · ' + esc(e.text) + '</div>').join('')
}

function cameraHtml(b) {
  const c = b.status.camera
  if (c.driver === 'webcam') return '<span>' + CAM.webcam + ' <span class="small">(chỉ kiểm tra hình được tại booth)</span></span>'
  return c.connected ? '<span class="good">Đã kết nối ' + esc(c.model) + '</span>' : '<span class="bad">Chưa kết nối' + (c.message ? ': ' + esc(c.message) : '') + '</span>'
}

function logHtml(b) {
  if (!b.log.length) return '<div class="small">Chưa có thao tác nào.</div>'
  return b.log.map(c => '<div><span class="small">' + clock(c.at) + '</span> ' + esc(CMD[c.type] ? CMD[c.type](c.args) : c.type) + ': <span class="' + (c.state === 'done' ? 'good' : STATE[c.state] ? '' : 'bad') + '">' + esc(STATE[c.state] || c.message) + '</span></div>').join('')
}

async function rename(b) {
  const v = await askText('Tên cho ' + (b.status.name || b.machine) + ': địa điểm hoặc tên máy, ví dụ "Go An Lạc" hay "Booth 1". Để trống thì hiện lại tên máy tính.', b.label)
  if (v === null) return
  try { await call('POST', '/api/admin/booth-name', { email: b.email, machine: b.machine, name: v }) } catch { return }
  refreshBooths()
}

async function allow(b, what, on) {
  try { await call('POST', '/api/admin/booth-allow', { email: b.email, machine: b.machine, what, on }) } catch { return }
  refreshBooths()
}

/** Công tắc của booth: chỉ hiện khi mở trang trong app trên máy chính. */
function allowHtml(b) {
  const s = b.status
  if (!(s.level >= 4)) return ''
  if (!b.canAllow) return viaApp ? '<div class="small">Muốn bật thay booth này từ máy chính: mở trang quản lý bằng trình duyệt, mục Khách, đánh dấu tài khoản này là "Máy của công ty".</div>' : ''
  return '<h3>Quyền xem từ xa</h3><div class="row">' + ['photos', 'live', 'enabled'].map(w => {
    const on = w === 'enabled' || s[w]
    return !on && s.refused.includes(w) ? '<span class="small">' + ALLOW[w][0].toUpperCase() + ALLOW[w].slice(1) + ': đã tắt tại booth, chỉ bật lại được tại booth</span>'
      : '<button data-allow="' + w + '" data-on="' + (on ? '' : 1) + '">' + (on ? 'Tắt ' : 'Bật ') + ALLOW[w] + '</button>'
  }).join('') + '</div>'
}

/** Booth của công ty chưa bật hỗ trợ từ xa. */
function idleHtml(b, i) {
  const l = b.last, busy = l && STATE[l.state]
  return '<div class="booth" style="padding:14px 16px"><div class="row"><span class="tag off">Chưa bật</span><b>' + esc(b.name || b.machine) + '</b><span class="small" style="flex:1">' + (b.version ? 'v' + esc(b.version) + ' · ' : '')
    + (b.refused ? 'Đã tắt tại booth, chỉ bật lại được tại booth bằng PIN.' : busy ? esc(busy) : l && l.state !== 'done' ? '<span class="bad">' + esc(l.message) + '</span>' : esc(b.owner || b.email)) + '</span>'
    + (b.refused ? '' : '<button class="pri" data-idle="' + i + '"' + (busy ? ' disabled' : '') + '>Bật hỗ trợ từ xa</button>') + '</div></div>'
}

function printerRow(b, p) {
  const s = b.status, names = s.printerNames.includes(p.name) || !p.name ? s.printerNames : [p.name, ...s.printerNames]
  const empty = p.paper === '4x6' ? 'Mặc định của máy' + (s.defaultPrinter ? ' (' + s.defaultPrinter + ')' : '') : 'Không dùng (in ra máy in chính)'
  const row = $('<div class="prn"><div><b>' + PAPER[p.paper][0] + '</b><br><span class="small">' + PAPER[p.paper][1] + (p.size ? ' · giấy ' + esc(p.size) : '') + '</span></div>'
    + '<div><select aria-label="' + PAPER[p.paper][0] + '"><option value="">' + esc(empty) + '</option>' + names.map(n => '<option value="' + esc(n) + '"' + (n === p.name ? ' selected' : '') + '>' + esc(n) + (s.printerNames.includes(n) ? '' : ' (không thấy)') + '</option>').join('') + '</select></div>'
    + '<div class="adj">' + ADJ.filter(a => a[0] !== 'gap' || p.paper === '2x6').map(a => '<label>' + a[1] + '<input type="number" data-k="' + a[0] + '" min="' + a[2] + '" max="' + a[3] + '" step="' + a[4] + '" value="' + p.adjust[a[0]] + '"></label>').join('')
    + '<button data-save>Lưu căn chỉnh</button><button data-test>In thử</button></div></div>').firstChild
  if (s.level >= 2) {
    const z = el1('<button class="small" style="margin-top:6px">Đổi khổ giấy…</button>')
    z.onclick = async () => {
      z.disabled = true
      try {
        const { sizes } = (await ask(b, 'printer.sizes', { paper: p.paper })).data
        const c = el1('<select style="margin-top:6px" aria-label="Khổ giấy của driver">' + options([['', 'Khổ mặc định của driver'], ...sizes.map(x => [x.value, x.label])], p.size) + '</select>')
        c.onchange = () => send(b, 'printer.size', { paper: p.paper, size: c.value })
        z.replaceWith(c)
      } catch (e) { alert(e.message); z.disabled = false }
    }
    row.children[1].append(z)
  }
  const sel = row.querySelector('select')
  sel.onchange = () => {
    if (p.driverSaved && !confirm('Đổi máy in sẽ mất cài đặt driver đã lưu (ví dụ cắt đôi). Muốn đặt lại phải làm tại booth. Vẫn đổi?')) { sel.value = p.name; return }
    send(b, 'printer.select', { paper: p.paper, name: sel.value })
  }
  row.querySelector('[data-save]').onclick = () => {
    const adjust = { ...p.adjust }
    for (const i of row.querySelectorAll('[data-k]')) {
      if (!i.value || !i.checkValidity()) { i.reportValidity(); if (!i.value) alert('Nhập đủ số căn chỉnh.'); return }
      adjust[i.dataset.k] = Number(i.value)
    }
    row.dataset.dirty = ''
    send(b, 'printer.adjust', { paper: p.paper, adjust })
  }
  row.querySelector('[data-test]').onclick = () => confirm('In một tờ thử khổ ' + p.paper + ' tại booth?') && send(b, 'printer.test', { paper: p.paper })
  row.oninput = e => { if (e.target.dataset.k) row.dataset.dirty = '1' }
  return row
}

function boothCard(key) {
  const el = $('<details class="booth"><summary></summary><div class="in"><div class="sub"></div><div data-tab="main" style="display:flex;flex-direction:column;gap:18px"><section data-info></section>'
    + '<div class="row"><button data-update>Cập nhật app</button></div><section data-allows></section>'
    + '<section><h3>Máy ảnh</h3><div class="row"><span data-cam></span><select data-driver aria-label="Nguồn ảnh"></select><button data-re>Kết nối lại máy ảnh</button></div><div data-live></div><div data-props></div></section>'
    + '<section><h3>Máy in</h3><div class="row"><span data-pstate></span><button data-penable></button></div><div data-printers></div></section>'
    + '<section><h3>Nhật ký thao tác</h3><div class="log" data-log></div></section></div></div></details>').firstChild
  el.dataset.key = key
  const q = s => el.querySelector(s)
  let b
  q('[data-update]').onclick = () => confirm('Tải và cài bản mới? App sẽ tự tắt rồi mở lại khi không có khách chụp.') && send(b, 'app.update')
  q('[data-allows]').onclick = e => {
    const x = e.target.closest('[data-allow]')
    if (!x) return
    const what = x.dataset.allow, on = Boolean(x.dataset.on)
    if (what === 'enabled' && !confirm('Tắt hỗ trợ từ xa trên booth này? Bạn vẫn bật lại được từ máy chính.')) return
    allow(b, what, on)
  }
  q('[data-re]').onclick = () => cameraOk(b) && send(b, 'camera.reconnect', { force: b.status.busy })
  q('[data-driver]').onchange = e => {
    if (cameraOk(b)) send(b, 'camera.driver', { driver: e.target.value, force: b.status.busy })
    else e.target.value = b.status.camera.driver
  }
  q('[data-penable]').onclick = () => send(b, 'printer.enable', { enabled: !b.status.printEnabled })
  const props = cameraProps(() => b)
  q('[data-props]').append(props.box)
  const live = livePlayer(() => b)
  q('[data-live]').append(live.box)
  const panels = { frames: framesPanel(() => b), events: eventsPanel(() => b), album: albumPanel(() => b), settings: settingsPanel(() => b) }
  const TABS = [['main', 'Tổng quan'], ['frames', 'Khung'], ['events', 'Sự kiện'], ['album', 'Album'], ['settings', 'Cài đặt']]
  for (const [k, p] of Object.entries(panels)) { const s = document.createElement('div'); s.dataset.tab = k; s.hidden = true; s.append(p.box); q('.in').append(s) }
  for (const [k, label] of TABS) {
    const t = el1('<button' + (k === 'main' ? ' class="on"' : '') + '>' + label + '</button>')
    t.onclick = () => {
      for (const x of q('.sub').children) x.className = x === t ? 'on' : ''
      for (const s of el.querySelectorAll('[data-tab]')) s.hidden = s.dataset.tab !== k
      if (k === 'main') return
      if (!(b.status.level >= 2)) { panels[k].body.textContent = 'Booth cần bản RonBooth mới hơn để dùng mục này. Bấm "Cập nhật app" ở mục Tổng quan.'; return }
      if (b.online) panels[k].open()
      else panels[k].say('Booth đang mất kết nối.', 'bad')
    }
    q('.sub').append(t)
  }
  // Nút nằm trong summary: chặn mặc định để bấm vào không mở hay đóng booth.
  q('summary').onclick = e => { if (e.target.closest('[data-rename]')) { e.preventDefault(); rename(b) } }
  let drawn = '', drawnSummary = ''
  el.update = nb => {
    b = nb
    // Chỉ vẽ lại khi có đổi, kẻo mất cú bấm "Đổi tên" rơi đúng lúc làm mới.
    const top = summaryHtml(b)
    if (top !== drawnSummary) q('summary').innerHTML = drawnSummary = top
    q('[data-info]').innerHTML = infoHtml(b)
    q('[data-allows]').innerHTML = allowHtml(b)
    q('[data-allows]').hidden = !q('[data-allows]').innerHTML
    q('[data-cam]').innerHTML = cameraHtml(b)
    q('[data-log]').innerHTML = logHtml(b)
    q('[data-pstate]').textContent = b.status.printEnabled ? 'Đang bật in ảnh' : 'Đang tắt in ảnh'
    q('[data-penable]').textContent = b.status.printEnabled ? 'Tắt in' : 'Bật in'
    const d = q('[data-driver]')
    if (document.activeElement !== d) {
      d.innerHTML = Object.keys(CAM).filter(k => k !== (b.status.platform === 'win32' ? 'gphoto2' : 'lumix')).map(k => '<option value="' + k + '">' + CAM[k] + '</option>').join('')
      d.value = b.status.camera.driver
    }
    // Đang chọn máy in hoặc gõ số căn chỉnh thì không vẽ lại, kẻo mất chữ đang nhập.
    const box = q('[data-printers]'), sig = JSON.stringify([b.status.printers, b.status.printerNames, b.status.defaultPrinter])
    if (sig !== drawn && !box.contains(document.activeElement) && !box.querySelector('[data-dirty="1"]')) {
      drawn = sig
      box.replaceChildren(...b.status.printers.map(p => printerRow(b, p)))
    }
    live.lock()
    for (const p of [props, ...Object.values(panels)]) p.lock()
    props.box.hidden = b.status.camera.driver === 'webcam' || !b.status.camera.connected || !(b.status.level >= 2)
    q('[data-tab=main]').querySelectorAll('button,select,input').forEach(x => { if (!props.box.contains(x) && !live.box.contains(x)) x.disabled = !b.online })
  }
  return el
}

async function refreshBooths() {
  const main = document.getElementById('booths')
  if (!main) return stopBooths()
  let j
  try {
    const r = await fetch('/api/admin/booths', { headers: { authorization: auth() } })
    j = await r.json()
    if (r.status === 401 || r.status === 429) { stopBooths(); return login(j.error) }
    if (!r.ok) throw new Error(j.error)
  } catch { document.getElementById('bnet').textContent = 'Không kết nối được máy chủ, đang thử lại…'; return }
  if (!main.isConnected) return
  document.getElementById('bnet').textContent = ''
  const idle = document.getElementById('bidle')
  idle.innerHTML = j.idle.map(idleHtml).join('')
  idle.onclick = e => { const x = e.target.closest('[data-idle]'); if (x) allow(j.idle[Number(x.dataset.idle)], 'enabled', true) }
  const cards = new Map([...main.children].filter(c => c.dataset.key).map(c => [c.dataset.key, c]))
  if (!j.booths.length && j.idle.length) return main.replaceChildren()
  if (!j.booths.length) {
    main.innerHTML = '<div class="booth" style="padding:18px"><b>Chưa có booth nào bật hỗ trợ từ xa.</b><div class="small" style="margin-top:6px">Trên booth: vào Admin, mục Hệ thống, bấm "Bật hỗ trợ từ xa" và nhập mã PIN. Booth cần có internet và đã đăng nhập bằng email ở mục Bản quyền.</div></div>'
    return
  }
  if (!cards.size) main.innerHTML = ''
  for (const b of j.booths) {
    const key = b.email + '|' + b.machine
    let el = cards.get(key)
    if (!el) { el = boothCard(key); el.open = j.booths.length === 1; main.append(el) }
    cards.delete(key)
    el.update(b)
  }
  for (const el of cards.values()) el.remove()
}

async function webAll(btn) {
  if (!confirm('Chuyển mã QR của mọi booth ' + (COMPANY ? '' : 'của bạn ') + 'đang kết nối sang trang web tải ảnh? Booth nào không muốn dùng thì đổi lại sau trong Cài đặt của booth đó.')) return
  btn.disabled = true
  try {
    const { booths } = await call('POST', '/api/admin/web-all', {})
    const sent = booths.filter(b => !b.skip), out = document.getElementById('bweb')
    out.innerHTML = '<div>' + (sent.length ? 'Đã gửi lệnh tới ' + sent.length + ' booth: ' + sent.map(b => esc(b.name)).join(', ') + '. Kết quả nằm trong nhật ký của từng booth.' : 'Chưa có booth nào nhận được lệnh.') + '</div>'
      + booths.filter(b => b.skip).map(b => '<div>Bỏ qua ' + esc(b.name) + ': ' + esc(b.skip) + '</div>').join('')
    refreshBooths()
  } catch {} finally { btn.disabled = false }
}

function loadBooths() {
  const app = document.getElementById('app')
  app.innerHTML = ''
  app.append(...head('booths').childNodes)
  app.append($('<main><div id="bnet" class="small bad" role="status"></div><div style="margin-bottom:14px"><button id="bwebgo">Dùng trang web tải ảnh cho mọi booth' + (COMPANY ? '' : ' của tôi') + '</button><div id="bweb" class="small" role="status" style="margin-top:6px"></div></div><div id="bidle"></div><div id="booths" class="small">Đang tải…</div></main>').firstChild)
  document.getElementById('booths').className = ''
  document.getElementById('bwebgo').onclick = e => webAll(e.currentTarget)
  stopBooths()
  boothTimer = setInterval(refreshBooths, 3000)
  refreshBooths()
}
`
