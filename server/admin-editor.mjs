// Các mục Khung, Sự kiện, Album, Cài đặt của một booth trong trang quản lý. Chạy trong trình duyệt, dùng chung với admin-booths.mjs.
export const editorCss = `
.booth .sub{display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--line);margin:0 0 4px}
.booth .sub button{background:none;border:0;border-bottom:2px solid transparent;border-radius:0;color:var(--muted);padding:8px 12px}
.booth .sub button.on{color:#fff;border-color:var(--acc)}
.booth fieldset{border:0;margin:0;padding:0;min-width:0;display:flex;flex-direction:column;gap:14px}[hidden]{display:none!important}
.booth .msg{min-height:20px}.booth .cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}
.booth .card{background:#141418;border:1px solid var(--line);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px;min-width:0}
.booth .card img{width:100%;height:150px;object-fit:contain;background:#0d0d10;border-radius:6px}.booth .card b{overflow-wrap:anywhere}
.booth .form{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px 16px}.booth .form label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--muted)}
.booth .form label.ck{flex-direction:row;align-items:flex-start;gap:8px;color:#eee}.booth .form label.ck input{margin-top:3px}.booth .form input[type=color]{padding:2px;height:37px;width:100%}
.booth h4{margin:6px 0 0;font-size:14px}.booth .edit{display:grid;grid-template-columns:minmax(240px,360px) minmax(0,1fr);gap:20px;align-items:start}
.booth .stage{position:relative;width:100%;border-radius:4px;overflow:hidden;touch-action:none;user-select:none;outline:1px solid var(--line)}
.booth .stage>img{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.booth .hole{position:absolute;background:#8d93a5}.booth .slot{position:absolute;border:2px solid var(--acc);cursor:move;display:flex;align-items:center;justify-content:center;font-weight:700;color:#fff;text-shadow:0 0 4px #000}
.booth .slot.on{box-shadow:0 0 0 2px #fff}.booth .slot i{position:absolute;right:-2px;bottom:-2px;width:20px;height:20px;background:var(--acc);cursor:nwse-resize}
.booth .qr{position:absolute;aspect-ratio:1;cursor:move;outline:2px solid #fff;background:#fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 11 11'%3E%3Cpath d='M1 1h3v3H1zM7 1h3v3H7zM1 7h3v3H1zM5 2h1v2H5zM5 5h2v1H5zM8 5h1v2H8zM6 7h1v1H6zM8 8h2v2H8zM5 9h2v1H5z'/%3E%3C/svg%3E") center/contain no-repeat}.booth .qr i{position:absolute;right:-2px;bottom:-2px;width:16px;height:16px;background:var(--acc);cursor:nwse-resize}
.booth .slots{width:100%;background:none}.booth .slots td,.booth .slots th{padding:4px 6px 4px 0;border:0}.booth .slots input{width:100%;min-width:58px}
.booth .thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}.booth .thumbs button{padding:6px;display:flex;flex-direction:column;gap:4px;font-size:12px}.booth .thumbs img{width:100%;height:150px;object-fit:contain}
.view{position:fixed;inset:0;background:rgba(0,0,0,.9);z-index:9;display:flex;flex-direction:column;align-items:center;gap:12px;padding:16px}.view img{flex:1;min-height:0;max-width:100%;object-fit:contain}.view .row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;align-items:center}
.view a{color:#fff}
.booth .thumbs button.on{outline:3px solid var(--acc);outline-offset:-1px}
@media(max-width:760px){.booth .edit{grid-template-columns:1fr}}
`

export const editorJs = String.raw`
const PROP = { mode: 'Chế độ chụp', iso: 'ISO', av: 'Khẩu độ', tv: 'Tốc độ màn trập', ev: 'Bù sáng', wb: 'Cân bằng trắng', kelvin: 'Nhiệt độ màu (K)', tint: 'Tint (xanh lá ↔ hồng)' }
const PAPERS = [['4x6', '4x6 (10x15 cm)'], ['2x6', 'Dải 2x6 (cắt đôi)'], ['5x7', '5x7 (13x18 cm)'], ['6x8', '6x8 (15x20 cm)'], ['A4', 'A4 (21x29,7 cm, in báo)']]
/** Cạnh ngắn, cạnh dài (mm) của trang thiết kế, để tính cỡ mã QR in trên giấy. */
const PAGE_MM = { '4x6': [101.6, 152.4], '2x6': [50.8, 152.4], '5x7': [127, 177.8], '6x8': [152.4, 203.2], A4: [210, 297] }
const RATIO = { '4x6': 4 / 6, '2x6': 2 / 6, '5x7': 5 / 7, '6x8': 6 / 8, A4: 210 / 297 }

async function api(method, url, body) {
  const file = body instanceof Blob
  const r = await fetch(url, { method, headers: { authorization: auth(), ...(file ? {} : { 'content-type': 'application/json' }) }, body: file ? body : body && JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (r.status === 401 || r.status === 429) { stopBooths(); login(j.error) }
  if (!r.ok) throw new Error(j.error || 'Lỗi máy chủ (' + r.status + ')')
  return j
}

/** Gửi lệnh và chờ booth làm xong; trả về { message, data } hoặc ném lỗi. */
async function ask(b, type, args) {
  const { id } = await api('POST', '/api/admin/booth-command', { email: b.email, machine: b.machine, type, args: args || {} })
  for (;;) {
    await new Promise(r => setTimeout(r, 500))
    const r = await api('GET', '/api/admin/booth-result?id=' + id)
    if (r.state === 'done') return r
    if (r.state !== 'queued' && r.state !== 'sent') throw new Error(r.message || 'Booth không trả lời.')
  }
}

async function upload(b, file) {
  if (file.size > 20e6) throw new Error('File quá lớn (tối đa 20 MB).')
  return (await api('POST', '/api/admin/booth-file?email=' + encodeURIComponent(b.email) + '&machine=' + encodeURIComponent(b.machine), file)).id
}

function chooseFile(accept, multiple) {
  return new Promise(done => {
    const i = document.createElement('input')
    i.type = 'file'; i.accept = accept; i.multiple = Boolean(multiple)
    i.onchange = () => done([...i.files])
    i.oncancel = () => done([])
    i.click()
  })
}

const picture = v => /^data:image\/(png|jpeg|gif);base64,[A-Za-z0-9+/=]*$/.test(String(v)) ? v : ''
const options = (list, value) => list.map(([v, l]) => '<option value="' + esc(v) + '"' + (String(v) === String(value) ? ' selected' : '') + '>' + esc(l) + '</option>').join('')
const el1 = h => $(h).firstElementChild

/** Khung chung của một mục: dòng thông báo + nội dung; run() khoá mục khi đang chờ booth. */
function panel(getBooth) {
  const box = el1('<fieldset><div class="msg small" role="status"></div><div data-body></div></fieldset>')
  const msg = box.querySelector('.msg'), body = box.querySelector('[data-body]')
  let waiting = false
  const say = (t, cls) => { msg.textContent = t; msg.className = 'msg small ' + (cls || '') }
  const lock = () => { box.disabled = waiting || !getBooth().online }
  const run = async (text, fn) => {
    if (waiting) return
    waiting = true; lock(); say(text)
    try { const t = await fn(); say(t || '', 'good') } catch (e) { say(e.message, 'bad') }
    waiting = false; lock()
  }
  return { box, body, run, say, lock }
}

/** Ô nhập theo danh sách [khoá, nhãn, loại, tuỳ chọn]. */
function form(fields, v) {
  const f = el1('<div class="form"></div>')
  for (const [k, label, type, extra] of fields) {
    if (type === 'head') { f.append(el1('<h4 style="grid-column:1/-1">' + esc(label) + '</h4>')); continue }
    const x = v[k]
    const attr = 'data-f="' + k + '"'
    f.append(el1(type === 'check' ? '<label class="ck"><input type="checkbox" ' + attr + (x ? ' checked' : '') + '><span>' + esc(label) + '</span></label>'
      : '<label>' + esc(label) + (type === 'select' ? '<select ' + attr + '>' + options(extra, x) + '</select>'
        : type === 'number' ? '<input type="number" ' + attr + ' min="' + extra[0] + '" max="' + extra[1] + '" step="' + (extra[2] || 1) + '" value="' + esc(x) + '" required>'
          : '<input type="' + type + '" ' + attr + ' value="' + esc(x) + '" placeholder="' + esc(extra || '') + '">') + '</label>'))
  }
  f.read = () => {
    const out = {}
    for (const i of f.querySelectorAll('[data-f]')) {
      if (!i.checkValidity()) { i.reportValidity(); throw new Error('Xem lại ô "' + i.closest('label').firstChild.textContent + '".') }
      out[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.type === 'number' ? Number(i.value) : i.value
    }
    return out
  }
  return f
}

// ---------------- Khung ----------------
function framesPanel(getBooth) {
  const p = panel(getBooth)
  let d
  const load = async () => { d = (await ask(getBooth(), 'event.list')).data; draw() }
  const reload = () => p.run('Đang lấy danh sách khung…', load)
  const act = (text, type, args) => p.run(text, async () => { const r = await ask(getBooth(), type, args); await load(); return r.message })
  const overlay = async t => {
    const [f] = await chooseFile('image/png')
    if (!f) return
    if (t && !confirm('Thay ảnh khung "' + t.name + '"? Ô ảnh được dò lại theo ảnh mới. Mọi sự kiện dùng khung này đều đổi theo.')) return
    p.run('Đang gửi ảnh khung…', async () => {
      const b = getBooth(), file = await upload(b, f)
      const r = await ask(b, 'template.overlay', { template: t ? t.id : '', name: f.name.replace(/\.png$/i, ''), file })
      await load()
      return r.message
    })
  }
  function draw() {
    const ev = d.events.find(e => e.id === d.current)
    p.body.replaceChildren(el1('<div><div class="row"><button class="pri" data-up>+ Thêm khung từ ảnh PNG</button><button data-new>+ Khung trống</button><button data-re>Tải lại</button></div>'
      + '<p class="small">' + (ev ? 'Đánh dấu khung dùng cho sự kiện đang chạy: <b>' + esc(ev.name) + '</b>. Áp dụng từ lượt chụp sau.' : 'Chưa chọn sự kiện đang chạy.') + '</p><div class="cards"></div>'
      + (ev ? '<p><button class="pri" data-use>Lưu khung của sự kiện</button></p>' : '') + '</div>'))
    const q = s => p.body.querySelector(s)
    q('[data-up]').onclick = () => overlay(null)
    q('[data-new]').onclick = () => edit({ id: '', name: 'Khung mới', paper: '4x6', orientation: 'portrait', background: '#ffffff', showCaption: true, slots: [{ x: .05, y: .05, w: .9, h: .75 }] }, '', [])
    q('[data-re]').onclick = reload
    for (const t of d.templates) {
      const c = el1('<div class="card"><img alt="" src="' + picture(t.preview) + '"><b>' + esc(t.name) + '</b><span class="small">' + esc(t.paper) + ' · ' + Number(t.slots) + ' ảnh</span>'
        + (ev ? '<label><input type="checkbox" data-t="' + esc(t.id) + '"' + (ev.templateIds.includes(t.id) ? ' checked' : '') + '> Dùng</label>' : '')
        + '<div class="acts"><button data-e>Sửa ô ảnh</button><button data-o>Thay ảnh</button><button data-c>Nhân bản</button><button data-x class="bad">Xoá</button></div></div>')
      c.querySelector('[data-e]').onclick = () => p.run('Đang mở khung…', async () => { const r = (await ask(getBooth(), 'template.get', { template: t.id })).data; edit(r.template, r.overlay, r.sizes) })
      c.querySelector('[data-o]').onclick = () => overlay(t)
      c.querySelector('[data-c]').onclick = () => act('Đang nhân bản…', 'template.save', { template: '', copyOf: t.id, value: { name: (t.name + ' (bản sao)').slice(0, 80) } })
      c.querySelector('[data-x]').onclick = () => confirm('Xoá khung "' + t.name + '"? Không lấy lại được.') && act('Đang xoá…', 'template.remove', { template: t.id })
      q('.cards').append(c)
    }
    if (ev) q('[data-use]').onclick = () => {
      const templates = [...p.body.querySelectorAll('[data-t]:checked')].map(i => i.dataset.t)
      if (!templates.length) return p.say('Chọn ít nhất một khung.', 'bad')
      act('Đang lưu…', 'event.templates', { event: ev.id, templates })
    }
  }

  /** Sửa một khung: kéo ô ảnh trên hình hoặc gõ số %. */
  function edit(t, overlaySrc, sizes) {
    t = { ...t, slots: t.slots.map(s => ({ ...s })) }
    let on = 0, dropOverlay = false, qr = t.qr ? { ...t.qr } : null
    // Booth 0.1.25 chưa báo cỡ nhỏ nhất, và từ chối mã dưới 12 mm.
    const qrMin = d.qr && Number(d.qr.min) || 12
    const b = getBooth(), printers = b.status.printerNames
    // Booth bản cũ chưa có khổ A4.
    const papers = PAPERS.filter(x => x[0] !== 'A4' || b.status.printers.some(y => y.paper === 'A4'))
    const names = t.printerName && !printers.includes(t.printerName) ? [t.printerName, ...printers] : printers
    const f = form([['name', 'Tên khung', 'text'], ['paper', 'Khổ in', 'select', papers], ['orientation', 'Hướng', 'select', [['portrait', 'Dọc'], ['landscape', 'Ngang']]], ['background', 'Màu nền', 'color'],
      ['printerName', 'Máy in riêng cho khung này', 'select', [['', 'Dùng máy in chung'], ...names.map(n => [n, n])]],
      ['cupsPageSize', 'Khổ giấy của driver', 'select', [['', 'Mặc định của driver'], ...(sizes || []).map(z => [z.value, z.label])]],
      ['showCaption', 'Ghi tên sự kiện và ngày ở chân khung (khi không có ảnh khung)', 'check']], { ...t, printerName: t.printerName || '', cupsPageSize: t.cupsPageSize || '' })
    const w = el1('<div class="edit"><div><div class="stage"></div><p class="small">Kéo ô để dời, kéo góc cam để đổi cỡ.' + (t.paper === '2x6' ? ' Hình là một dải.' : '') + '</p></div><div style="display:flex;flex-direction:column;gap:14px;min-width:0"><div data-form></div>'
      + '<div style="overflow-x:auto"><table class="slots"><thead><tr><th>Ô</th><th>Trái %</th><th>Trên %</th><th>Rộng %</th><th>Cao %</th><th></th></tr></thead><tbody></tbody></table></div>'
      + '<div class="acts"><button data-add>+ Thêm ô</button>' + [[1, 1], [1, 2], [1, 3], [1, 4], [2, 2], [2, 3]].map(g => '<button data-grid="' + g + '">' + (g[0] === 1 ? g[1] + ' ảnh' : 'Lưới ' + g[0] + 'x' + g[1]) + '</button>').join('') + (overlaySrc && t.id ? '<button data-detect>Tự dò lại ô ảnh</button><button data-drop>Bỏ ảnh khung</button>' : '') + '</div>'
      + (d.qr ? '<div class="form"><label class="ck"><input type="checkbox" data-qr' + (qr ? ' checked' : '') + '> In mã QR tải ảnh lên tờ ảnh (mỗi lượt chụp một mã). Kéo mã trên hình để dời, kéo góc cam để đổi cỡ.</label><label data-mmbox><span></span><input type="range" min="' + qrMin + '" max="40" step="0.5" data-mm></label></div><p class="small" data-qrnote></p>' : '')
      + '<div class="row"><button class="pri" data-ok>Lưu khung</button><button data-back>Quay lại</button></div></div></div>')
    const stage = w.querySelector('.stage'), tb = w.querySelector('tbody')
    w.querySelector('[data-form]').append(f)
    const val = k => f.querySelector('[data-f="' + k + '"]').value
    const round = v => Math.round(v * 1000) / 1000
    const clamp = (v, a, z) => Math.min(Math.max(v, a), z)
    const pageMm = () => { const [a, z] = PAGE_MM[val('paper')]; return val('paper') !== '2x6' && val('orientation') === 'landscape' ? [z, a] : [a, z] }
    const hits = q => { const [W, H] = pageMm(); return t.slots.some(s => q.x < s.x + s.w && s.x < q.x + q.mm / W && q.y < s.y + s.h && s.y < q.y + q.mm / H) }
    /** Góc đầu tiên không đè lên ảnh khách, cách mép 4 mm. */
    const firstQr = () => {
      const [W, H] = pageMm(), mm = 16, x = [(W - mm - 4) / W, 4 / W], y = [(H - mm - 4) / H, 4 / H]
      const all = [[x[0], y[0]], [x[1], y[0]], [x[0], y[1]], [x[1], y[1]]].map(c => ({ x: c[0], y: c[1], mm }))
      return all.find(q => !hits(q)) || all[0]
    }
    const paintQr = () => {
      const old = stage.querySelector('.qr')
      if (old) old.remove()
      if (!d.qr) return
      w.querySelector('[data-mmbox]').hidden = !qr
      const note = w.querySelector('[data-qrnote]')
      note.textContent = ''
      if (!qr) return
      const [W, H] = pageMm()
      qr.x = clamp(qr.x, 0, 1 - qr.mm / W); qr.y = clamp(qr.y, 0, 1 - qr.mm / H)
      stage.append(el1('<div class="qr" style="left:' + qr.x * 100 + '%;top:' + qr.y * 100 + '%;width:' + qr.mm / W * 100 + '%"><i></i></div>'))
      w.querySelector('[data-mm]').value = qr.mm
      w.querySelector('[data-mmbox] span').textContent = 'Cỡ mã: ' + qr.mm + ' mm'
      note.textContent = [qr.mm < 11 ? 'Mã dưới 11 mm rất nhỏ, chỉ quét được khi tờ in sắc nét. Hãy in thử và quét trước khi dùng.' : qr.mm < 14 && 'Mã nhỏ hơn 14 mm, một số điện thoại cũ có thể khó quét.', hits(qr) && 'Mã đang đè lên ô ảnh, có thể che khách.',
        !d.qr.web && 'Mã chỉ được in khi mã QR của booth mở tới trang web tải ảnh (mục Cài đặt).'].filter(Boolean).join(' ')
    }
    const paint = table => {
      const strip = val('paper') === '2x6', r = RATIO[val('paper')]
      f.querySelector('[data-f="orientation"]').disabled = strip
      stage.style.aspectRatio = String(!strip && val('orientation') === 'landscape' ? 1 / r : r)
      stage.style.background = val('background')
      const pos = s => 'left:' + s.x * 100 + '%;top:' + s.y * 100 + '%;width:' + s.w * 100 + '%;height:' + s.h * 100 + '%'
      stage.innerHTML = t.slots.map(s => '<div class="hole" style="' + pos(s) + '"></div>').join('') + (overlaySrc && !dropOverlay ? '<img alt="" src="' + picture(overlaySrc) + '">' : '')
        + t.slots.map((s, i) => '<div class="slot' + (i === on ? ' on' : '') + '" data-i="' + i + '" style="' + pos(s) + '">' + (i + 1) + '<i></i></div>').join('')
      paintQr()
      if (table === false) return
      tb.innerHTML = t.slots.map((s, i) => '<tr><td>' + (i + 1) + '</td>' + ['x', 'y', 'w', 'h'].map(k => '<td><input type="number" step="0.1" min="0" max="100" aria-label="Ô ' + (i + 1) + ' ' + k + '" data-i="' + i + '" data-k="' + k + '" value="' + Math.round(s[k] * 1000) / 10 + '"></td>').join('') + '<td><button data-del="' + i + '" aria-label="Xoá ô ' + (i + 1) + '">✕</button></td></tr>').join('')
    }
    const dragQr = e => {
      e.preventDefault()
      const from = { ...qr }, r = stage.getBoundingClientRect(), size = e.target.tagName === 'I', x0 = e.clientX, y0 = e.clientY, [W, H] = pageMm()
      stage.setPointerCapture(e.pointerId)
      stage.onpointermove = m => {
        const dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height
        if (size) qr.mm = Math.round(clamp(from.mm + Math.max(dx * W, dy * H), qrMin, Math.max(qrMin, Math.min(40, (1 - from.x) * W, (1 - from.y) * H))) * 2) / 2
        else { qr.x = clamp(from.x + dx, 0, 1 - qr.mm / W); qr.y = clamp(from.y + dy, 0, 1 - qr.mm / H) }
        paintQr()
      }
      stage.onpointerup = stage.onpointercancel = () => { stage.onpointermove = null }
    }
    stage.onpointerdown = e => {
      if (e.target.closest('.qr')) return dragQr(e)
      const h = e.target.closest('.slot')
      if (!h) return
      e.preventDefault()
      on = Number(h.dataset.i)
      const s = t.slots[on], from = { ...s }, r = stage.getBoundingClientRect(), size = e.target.tagName === 'I', x0 = e.clientX, y0 = e.clientY
      stage.setPointerCapture(e.pointerId)
      stage.onpointermove = m => {
        const dx = (m.clientX - x0) / r.width, dy = (m.clientY - y0) / r.height
        if (size) { s.w = round(clamp(from.w + dx, .02, 1 - s.x)); s.h = round(clamp(from.h + dy, .02, 1 - s.y)) }
        else { s.x = round(clamp(from.x + dx, 0, 1 - s.w)); s.y = round(clamp(from.y + dy, 0, 1 - s.h)) }
        paint()
      }
      stage.onpointerup = stage.onpointercancel = () => { stage.onpointermove = null }
      paint()
    }
    tb.oninput = e => {
      const s = t.slots[e.target.dataset.i]
      if (!s || e.target.value === '') return
      s[e.target.dataset.k] = Number(e.target.value) / 100
      on = Number(e.target.dataset.i)
      paint(false)
    }
    tb.onclick = e => {
      const i = e.target.dataset.del
      if (i === undefined) return
      if (t.slots.length < 2) return p.say('Khung cần ít nhất 1 ô ảnh.', 'bad')
      t.slots.splice(Number(i), 1); on = 0; paint()
    }
    f.oninput = e => { if (e.target.dataset.f === 'printerName') f.querySelector('[data-f="cupsPageSize"]').innerHTML = options([['', 'Mặc định của driver']], ''); paint(false) }
    if (d.qr) {
      w.querySelector('[data-qr]').onchange = e => { qr = e.target.checked ? firstQr() : null; paintQr() }
      w.querySelector('[data-mm]').oninput = e => { qr.mm = Number(e.target.value); paintQr() }
    }
    w.querySelector('[data-add]').onclick = () => { t.slots.push({ x: .3, y: .3, w: .4, h: .3 }); on = t.slots.length - 1; paint() }
    w.querySelectorAll('[data-grid]').forEach(x => x.onclick = () => {
      const [c, n] = x.dataset.grid.split(',').map(Number), m = .05, g = .02, cw = (1 - 2 * m - g * (c - 1)) / c, ch = (1 - 2 * m - .12 - g * (n - 1)) / n
      t.slots = Array.from({ length: c * n }, (_, i) => ({ x: round(m + (i % c) * (cw + g)), y: round(m + Math.floor(i / c) * (ch + g)), w: round(cw), h: round(ch) }))
      on = 0; paint()
    })
    const det = w.querySelector('[data-detect]'), dr = w.querySelector('[data-drop]')
    if (det) det.onclick = () => p.run('Đang dò ô ảnh…', async () => { t.slots = (await ask(getBooth(), 'template.detect', { template: t.id })).data.slots; on = 0; paint(); return 'Đã dò lại ' + t.slots.length + ' ô ảnh, bấm Lưu khung để giữ.' })
    if (dr) dr.onclick = () => { dropOverlay = !dropOverlay; dr.textContent = dropOverlay ? 'Giữ lại ảnh khung' : 'Bỏ ảnh khung'; paint(false) }
    w.querySelector('[data-back]').onclick = () => { p.say(''); draw() }
    w.querySelector('[data-ok]').onclick = () => p.run('Đang lưu khung…', async () => {
      const v = f.read()
      const r = await ask(getBooth(), 'template.save', { template: t.id, value: { ...v, slots: t.slots, dropOverlay, ...(d.qr ? { qr } : {}) } })
      await load()
      return r.message
    })
    p.body.replaceChildren(w)
    paint()
  }
  p.open = reload
  return p
}

// ---------------- Sự kiện ----------------
const FILTERS = [['none', 'Gốc'], ['bw', 'Đen trắng'], ['noir', 'Noir'], ['film', 'Film'], ['warm', 'Ấm áp'], ['cool', 'Mát lạnh'], ['vivid', 'Rực rỡ'], ['bright', 'Trong trẻo'], ['vintage', 'Cổ điển']]
const EVENT_FIELDS = [
  ['name', 'Tên sự kiện', 'text'], ['welcomeText', 'Lời chào trên màn hình', 'text'], ['date', 'Ngày', 'date'], ['accentColor', 'Màu chủ đạo', 'color'],
  ['countdownSec', 'Đếm ngược (giây)', 'number', [1, 10]], ['reviewSec', 'Xem lại mỗi ảnh (giây, 0 = tắt)', 'number', [0, 10, .5]], ['copies', 'Số bản in mặc định', 'number', [1, 10]], ['printLimit', 'Giới hạn tờ in (0 = không giới hạn)', 'number', [0, 100000]],
  ['albumUrl', 'Link album cho khách (không dùng khi mã QR mở trang web)', 'text', 'https://…'], ['phoneUpload', 'Cho khách in ảnh từ điện thoại', 'check'], ['guestGallery', 'Cho khách xem lại ảnh đã chụp', 'check'], ['albumQr', 'Cho khách thấy mã QR album cả sự kiện', 'check'],
  [0, 'Màn hình chụp', 'head'],
  ['shootLiveView', 'Hiện hình máy ảnh lúc đếm ngược', 'check'], ['shootCrop', 'Cắt hình xem trước đúng tỉ lệ ô ảnh', 'check'], ['shootFrame', 'Hiện khung lên hình lúc chụp để canh góc', 'check'], ['shootFlash', 'Chớp trắng khi chụp', 'check'], ['shootThumbs', 'Hiện ảnh nhỏ các tấm đã chụp', 'check'], ['shootCancel', 'Nút Huỷ cho khách', 'check'],
  ['thumbPosition', 'Vị trí ảnh nhỏ', 'select', [['bottom', 'Dưới'], ['top', 'Trên'], ['left', 'Trái'], ['right', 'Phải']]], ['cheeseText', 'Chữ hiện lúc chụp (trống = tắt)', 'text'],
  [0, 'Màu ảnh', 'head'],
  ['filterMode', 'Bộ lọc', 'select', [['off', 'Tắt'], ['fixed', 'Một bộ lọc cho cả sự kiện'], ['guest', 'Cho khách tự chọn']]], ['filter', 'Bộ lọc dùng / chọn sẵn', 'select', FILTERS], ['beauty', 'Làm mịn da (0 = tắt)', 'number', [0, 10]], ['toneAdjust', 'Cho chỉnh sáng và màu ở màn xem lại', 'check'], ['makeupAdjust', 'Cho chỉnh mịn da và trang điểm ở màn xem lại', 'check'],
  [0, 'Gửi ảnh và ảnh động', 'head'],
  ['airdrop', 'Nút AirDrop (chỉ Mac)', 'check'], ['zalo', 'Nút Gửi qua Zalo', 'check'], ['frameGif', 'Tạo thêm GIF khi khung có từ 2 ảnh', 'check'], ['gifMode', 'Nút Ảnh GIF', 'check'], ['boomerangMode', 'Nút Boomerang', 'check'],
  [0, 'Hoá trang AI (chỉ booth của công ty bạn)', 'head'],
  ['aiMode', 'Cho khách hoá trang bằng AI', 'check'], ['aiFreeText', 'Cho khách tự mô tả nhân vật', 'check'], ['aiTries', 'Số ảnh AI tối đa mỗi lượt chụp', 'number', [1, 5]], ['aiLabel', 'In dòng "Ảnh tạo bằng AI" ở góc ảnh', 'check'],
  [0, 'Phông xanh', 'head'],
  ['gs.enabled', 'Bật phông xanh', 'check'], ['gs.color', 'Màu cần xoá', 'color'], ['gs.tolerance', 'Độ nhạy (0-100)', 'number', [0, 100]], ['gs.smoothness', 'Độ mịn viền (0-100)', 'number', [0, 100]], ['gs.pick', 'Chọn ảnh nền', 'select', [['guest', 'Khách tự chọn'], ['cycle', 'Tự đổi mỗi lượt']]]
]
const WELCOME_FIELDS = [
  [0, 'Hình nền màn hình chờ (chọn hình ở phần Ảnh kèm sự kiện)', 'head'],
  ['welcomeDim', 'Làm tối hình (%, 0 = tắt)', 'number', [0, 80]], ['welcomeHideText', 'Ẩn tên sự kiện và lời chào khi hình đã có chữ', 'check']
]
const EVENT_DEFAULT = { welcomeDim: 40, welcomeHideText: false, reviewSec: 2, albumUrl: '', phoneUpload: false, guestGallery: true, albumQr: true, shootLiveView: true, shootCrop: true, shootFrame: true, shootFlash: true, shootThumbs: true, shootCancel: true, thumbPosition: 'bottom', cheeseText: 'Cười lên nào!', filterMode: 'off', filter: 'none', beauty: 0, toneAdjust: true, makeupAdjust: true, airdrop: true, zalo: true, frameGif: true, gifMode: false, boomerangMode: false, aiMode: false, aiFreeText: false, aiTries: 2, aiLabel: false }

function eventsPanel(getBooth) {
  const p = panel(getBooth)
  let d
  const load = async () => { d = (await ask(getBooth(), 'event.list')).data; draw() }
  const act = (text, type, args) => p.run(text, async () => { const r = await ask(getBooth(), type, args); await load(); return r.message })
  const open = async id => edit((await ask(getBooth(), 'event.get', { event: id })).data)
  function draw() {
    const w = el1('<div><p><button class="pri" data-new>+ Tạo sự kiện</button></p><div class="log"></div></div>')
    w.querySelector('[data-new]').onclick = async () => { const name = await askText('Tên sự kiện mới', ''); if (name && name.trim()) p.run('Đang tạo…', async () => { const r = await ask(getBooth(), 'event.save', { event: '', value: { name: name.trim().slice(0, 150) } }); await open(r.data.id); return r.message }) }
    for (const e of d.events) {
      const run = e.id === d.current
      const r = el1('<div class="row" style="border-top:1px solid var(--line);padding:10px 0"><b>' + esc(e.name) + '</b><span class="small" style="flex:1">' + esc(e.date) + ' · ' + Number(e.templateIds.length) + ' khung</span>' + (run ? '<span class="tag lic">Đang chạy</span>' : '<button data-run>Chạy sự kiện này</button>') + '<button data-e>Sửa</button><button data-c>Nhân bản</button><button data-z>Đặt lại số in</button>' + (run ? '' : '<button data-x class="bad">Xoá</button>') + '</div>')
      const on = (s, fn) => { const x = r.querySelector(s); if (x) x.onclick = fn }
      on('[data-run]', () => act('Đang đổi sự kiện…', 'event.select', { event: e.id }))
      on('[data-e]', () => p.run('Đang mở sự kiện…', () => open(e.id)))
      on('[data-c]', () => act('Đang nhân bản…', 'event.save', { event: '', copyOf: e.id, value: { name: (e.name + ' (bản sao)').slice(0, 150) } }))
      on('[data-z]', () => confirm('Đặt số tờ đã in của "' + e.name + '" về 0?') && act('Đang đặt lại…', 'event.resetPrint', { event: e.id }))
      on('[data-x]', () => confirm('Xoá sự kiện "' + e.name + '"? Ảnh đã chụp vẫn giữ trên booth.') && act('Đang xoá…', 'event.remove', { event: e.id }))
      w.querySelector('.log').append(r)
    }
    p.body.replaceChildren(w)
  }
  function edit(x) {
    const ev = x.event, gs = ev.greenScreen
    // Booth bản cũ chưa có hình nền màn chờ.
    const f = form(x.welcome === undefined ? EVENT_FIELDS : [...EVENT_FIELDS, ...WELCOME_FIELDS], { ...EVENT_DEFAULT, ...ev, 'gs.enabled': gs.enabled, 'gs.color': gs.color, 'gs.tolerance': gs.tolerance, 'gs.smoothness': gs.smoothness, 'gs.pick': gs.pick })
    const w = el1('<div style="display:flex;flex-direction:column;gap:14px"></div>')
    const read = () => {
      const v = f.read(), g = {}
      for (const k of Object.keys(v)) if (k.startsWith('gs.')) { g[k.slice(3)] = v[k]; delete v[k] }
      return { ...v, ...(picked && { aiPick: picked }), greenScreen: g }
    }
    // Nhân vật AI: danh sách nằm ở máy chủ, booth chỉ giữ mã các nhân vật được chọn. Công ty mua chưa có phần này.
    const cast = el1('<div><h4>Nhân vật hoá trang AI của sự kiện này</h4><div class="small" data-list>Đang tải…</div></div>')
    let picked = ev.aiPick
    if (COMPANY) cast.hidden = true
    else api('GET', '/api/admin/ai-characters').then(({ characters }) => {
      const list = cast.querySelector('[data-list]')
      list.className = 'row'
      list.replaceChildren(...characters.map(c => {
        const r = el1('<label class="ck" style="width:200px"><input type="checkbox"' + ((picked ? picked.includes(c.id) : !c.own) ? ' checked' : '') + '>' + (picture(c.image) ? '<img alt="" src="' + picture(c.image) + '" style="width:60px;height:40px;object-fit:cover;border-radius:6px">' : '') + '<span>' + esc(c.label) + '</span></label>')
        r.querySelector('input').dataset.c = c.id
        return r
      }))
      list.onchange = () => { picked = [...list.querySelectorAll('input:checked')].map(i => i.dataset.c) }
    }).catch(e => { cast.querySelector('[data-list]').textContent = e.message })
    const pics = el1('<div><h4>Ảnh kèm sự kiện</h4></div>')
    const drop = use => p.run('Đang bỏ ảnh…', async () => { const r = await ask(getBooth(), 'event.save', { event: ev.id, value: { ...read(), drop: [use] } }); await open(ev.id); return r.message })
    const add = (use, accept, many) => async () => {
      const files = await chooseFile(accept, many)
      if (files.length) p.run('Đang gửi ảnh…', async () => {
        const v = read()
        await ask(getBooth(), 'event.save', { event: ev.id, value: v })
        for (const file of files) await ask(getBooth(), 'event.image', { event: ev.id, use, file: await upload(getBooth(), file) })
        await open(ev.id)
        return 'Đã gửi ' + files.length + ' ảnh.'
      })
    }
    for (const [use, label, has, accept, many] of [...(x.welcome === undefined ? [] : [['welcome', 'Hình nền màn hình chờ', x.welcome, 'image/png,image/jpeg']]), ['cheese', 'Ảnh PNG thay chữ lúc chụp', x.cheese, 'image/png'], ['motion', 'Ảnh phủ cho GIF, Boomerang', x.motion, 'image/png'], ['background', 'Ảnh nền phông xanh: ' + x.backgrounds + ' ảnh', x.backgrounds, 'image/png,image/jpeg', true]]) {
      const r = el1('<div class="row" style="padding:6px 0"><span>' + esc(label) + (use === 'background' ? '' : has ? ': <span class="good">đã có</span>' : ': chưa có') + '</span><button data-a>' + (has && !many ? 'Đổi ảnh' : 'Thêm ảnh') + '</button>' + (has ? '<button data-d>' + (many ? 'Bỏ hết' : 'Bỏ ảnh') + '</button>' : '') + '</div>')
      r.querySelector('[data-a]').onclick = add(use, accept, many)
      if (has) r.querySelector('[data-d]').onclick = () => confirm('Bỏ ảnh này khỏi sự kiện?') && drop(many ? 'backgrounds' : use)
      pics.append(r)
    }
    const bar = el1('<div class="row"><button class="pri" data-ok>Lưu sự kiện</button><button data-back>Quay lại</button><span class="small">Khung dùng cho sự kiện chọn ở mục Khung. Áp dụng từ lượt chụp sau.</span></div>')
    bar.querySelector('[data-ok]').onclick = () => p.run('Đang lưu…', async () => { const r = await ask(getBooth(), 'event.save', { event: ev.id, value: read() }); await load(); return r.message })
    bar.querySelector('[data-back]').onclick = () => p.run('Đang tải…', load)
    w.append(f, cast, pics, bar)
    p.body.replaceChildren(w)
  }
  p.open = () => p.run('Đang lấy danh sách sự kiện…', load)
  return p
}

// ---------------- Album ----------------
function albumPanel(getBooth) {
  const p = panel(getBooth)
  let events = [], current = ''
  /** Các lượt đang đánh dấu để xoá; null khi không ở chế độ chọn. */
  let picked = null
  const canRemove = () => getBooth().status.level >= 5
  async function remove(ids, page) {
    if (!ids.length || !confirm('Xoá ' + ids.length + ' lượt chụp?\n\nẢnh trên booth vào Thùng rác của máy đó. Ảnh trên web (album online và trang tải ảnh của khách) bị xoá hẳn, mã QR đã phát không mở được nữa.')) return
    p.run('Đang xoá…', async () => {
      const r = await ask(getBooth(), 'album.remove', { event: current, sessions: ids })
      const list = async n => (await ask(getBooth(), 'album.list', { event: current, page: n })).data
      let a = await list(page)
      if (!a.items.length && page > 0) a = await list(page - 1)
      draw(a)
      return r.message
    })
  }
  const show = (ev, page) => p.run('Đang lấy ảnh từ booth…', async () => {
    const a = (await ask(getBooth(), 'album.list', { event: ev, page })).data
    current = ev
    draw(a)
  })
  function draw(a) {
    // Số do booth gửi lên: ép về số trước khi ghép vào trang.
    a = { ...a, page: Number(a.page), pages: Number(a.pages), total: Number(a.total) }
    picked = null
    const url = getBooth().status.albumUrl
    const w = el1('<div><div class="row"><select aria-label="Sự kiện">' + options(events.map(e => [e.id, e.name + ' (' + e.date + ')']), current) + '</select><button data-re>Tải lại</button>' + (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" style="color:var(--acc)">Mở album online của sự kiện đang chạy</a>' : '') + '</div>'
      + '<p class="small">' + a.total + ' lượt chụp. Ảnh lấy thẳng từ booth, không lưu trên NAS.' + (canRemove() ? '' : ' Muốn xoá ảnh từ đây, booth cần cập nhật RonBooth.') + '</p>' + (canRemove() && a.items.length ? '<div class="row" style="margin-bottom:12px"><button data-pick>Chọn ảnh để xoá</button><button data-del class="bad" hidden></button></div>' : '') + '<div class="thumbs"></div><div class="row" style="margin-top:12px"><button data-p>Trang trước</button><span class="small">' + (a.page + 1) + ' / ' + Math.max(1, a.pages) + '</span><button data-n>Trang sau</button></div></div>')
    w.querySelector('select').onchange = e => show(e.target.value, 0)
    w.querySelector('[data-re]').onclick = () => show(current, a.page)
    const prev = w.querySelector('[data-p]'), next = w.querySelector('[data-n]')
    prev.disabled = a.page < 1; next.disabled = a.page + 1 >= a.pages
    prev.onclick = () => show(current, a.page - 1)
    next.onclick = () => show(current, a.page + 1)
    const pick = w.querySelector('[data-pick]'), del = w.querySelector('[data-del]')
    const mark = () => {
      pick.textContent = picked ? 'Thôi chọn' : 'Chọn ảnh để xoá'
      del.hidden = !picked
      del.disabled = !picked || !picked.size
      del.textContent = picked && picked.size ? 'Xoá ' + picked.size + ' lượt đã chọn' : 'Bấm vào ảnh muốn xoá'
      w.querySelectorAll('.thumbs button').forEach((c, i) => {
        const on = Boolean(picked && picked.has(a.items[i].id))
        c.classList.toggle('on', on)
        if (picked) c.setAttribute('aria-pressed', on); else c.removeAttribute('aria-pressed')
      })
    }
    if (pick) {
      pick.onclick = () => { picked = picked ? null : new Set(); mark() }
      del.onclick = () => remove([...picked], a.page)
    }
    for (const s of a.items) {
      const c = el1('<button><img alt="Lượt chụp ' + esc(when(s.at)) + '" src="' + picture(s.thumb) + '"><span>' + esc(when(s.at)) + '</span><span class="small">In ' + Number(s.printed) + ' tờ</span></button>')
      c.onclick = () => {
        if (!picked) return view(s, 0, a.page)
        if (!picked.delete(s.id)) picked.add(s.id)
        mark()
      }
      w.querySelector('.thumbs').append(c)
    }
    p.body.replaceChildren(w)
  }
  async function view(s, n, page) {
    document.querySelector('.view')?.remove()
    const v = el1('<div class="view" role="dialog" aria-label="Xem ảnh"><div class="row"><button data-c>Đóng</button>' + Array.from({ length: Number(s.photos) + 1 + (s.gif ? 1 : 0) }, (_, i) => '<button data-n="' + i + '"' + (i === n ? ' class="pri"' : '') + '>' + (i > Number(s.photos) ? 'Ảnh GIF' : i ? 'Ảnh ' + i : 'Ảnh in') + '</button>').join('') + '<a data-dl hidden>Tải về</a>' + (canRemove() ? '<button data-x class="bad">Xoá lượt này</button>' : '') + '</div><span role="status">Đang lấy ảnh từ booth…</span></div>')
    const close = () => { v.remove(); document.removeEventListener('keydown', esc_) }
    const esc_ = e => { if (e.key === 'Escape') close() }
    document.addEventListener('keydown', esc_)
    v.querySelector('[data-c]').onclick = close
    v.querySelectorAll('[data-n]').forEach(x => x.onclick = () => { close(); view(s, Number(x.dataset.n), page) })
    const x = v.querySelector('[data-x]')
    if (x) x.onclick = () => { close(); remove([s.id], page) }
    document.body.append(v)
    const st = v.querySelector('[role=status]')
    try {
      const src = picture((await ask(getBooth(), 'album.image', { event: current, session: s.id, n })).data.image)
      const img = new Image()
      img.src = src; img.alt = 'Ảnh khách chụp'
      st.replaceWith(img)
      const a = v.querySelector('[data-dl]')
      a.href = src; a.download = s.id + (n ? '-' + n : '-in') + (src.startsWith('data:image/gif') ? '.gif' : '.jpg'); a.hidden = false
    } catch (e) { st.textContent = e.message }
  }
  p.open = () => {
    if (!getBooth().status.photos) {
      p.body.innerHTML = '<p>Booth này chưa cho xem ảnh từ xa. ' + (getBooth().canAllow && !getBooth().status.refused.includes('photos') && getBooth().status.level >= 4 ? 'Bật ở mục Tổng quan, phần Quyền xem từ xa.' : 'Trên booth: Admin, mục Hệ thống, bấm "Cho xem ảnh từ xa" và nhập PIN.') + '</p>'
      return
    }
    p.run('Đang lấy ảnh từ booth…', async () => {
      const d = (await ask(getBooth(), 'event.list')).data
      events = d.events
      current = d.current || (events[0] && events[0].id) || ''
      if (!current) { p.body.textContent = 'Booth chưa có sự kiện nào.'; return }
      draw((await ask(getBooth(), 'album.list', { event: current, page: 0 })).data)
    })
  }
  return p
}

// ---------------- Cài đặt chung ----------------
function settingsPanel(getBooth) {
  const p = panel(getBooth)
  const load = async () => draw((await ask(getBooth(), 'settings.get')).data)
  function draw(s) {
    const f = form([
      [0, 'Hình máy ảnh', 'head'], ['autoDetect', 'Tự dò máy ảnh USB', 'check'], ['mirror', 'Lật hình xem trước như gương', 'check'], ['rotate', 'Xoay hình máy ảnh', 'select', [[0, 'Không xoay'], [90, 'Phải 90°'], [180, '180°'], [270, 'Trái 90°']]],
      ...(s.camera.driver === 'webcam' ? [['webcam', 'Webcam / thẻ HDMI', 'select', [['', 'Mặc định'], ...s.webcams.filter(w => w.id).map(w => [w.id, w.label]), ...(s.camera.webcamDeviceId && !s.webcams.some(w => w.id === s.camera.webcamDeviceId) ? [[s.camera.webcamDeviceId, 'Đang chọn']] : [])]]] : []),
      [0, 'Chia sẻ QR', 'head'], ['share', 'Bật chia sẻ ảnh qua QR', 'check'], ['qr', 'Mã QR mở', 'select', [['local', 'Trang trên booth (cùng Wi-Fi)'], ['web', 'Trang web (khách dùng 4G)'], ['drive', 'Ảnh trên Google Drive']]], ...('webKeepDays' in s.share ? [['webDays', 'Giữ ảnh trên web (ngày, 0 là không tự xoá)', 'number', [0, 3650]]] : []), ['port', 'Cổng', 'number', [1024, 65535]], ['wifi', 'Tên Wi-Fi hiện cho khách', 'text'], ['wifiPw', 'Mật khẩu Wi-Fi mới', 'text', s.hasWifiPassword ? 'Đang có, để trống để giữ' : 'Chưa có'],
      [0, 'Hệ thống', 'head'], ['idle', 'Quay về màn chào sau (giây)', 'number', [15, 3600]], ['kiosk', 'Chế độ kiosk (toàn màn hình)', 'check'], ['originals', 'Chép cả ảnh gốc vào album', 'check'], ['pin', 'Mã PIN mới (4-8 số)', 'text', 'Để trống để giữ']
    ], { autoDetect: s.camera.autoDetect !== false, mirror: s.camera.mirrorLiveView, rotate: s.camera.rotate || 0, webcam: s.camera.webcamDeviceId || '', share: s.share.enabled, qr: s.share.qrSource || 'local', webDays: s.share.webKeepDays || 0, port: s.share.port, wifi: s.share.wifiName, wifiPw: '', idle: s.idleResetSec, kiosk: s.kiosk, originals: s.album.originals, pin: '' })
    const w = el1('<div style="display:flex;flex-direction:column;gap:14px"></div>')
    const bar = el1('<div class="row"><button class="pri" data-ok>Lưu cài đặt</button><button data-restart>Mở lại app trên booth</button></div>')
    bar.querySelector('[data-ok]').onclick = () => {
      let v
      try { v = f.read() } catch (e) { return p.say(e.message, 'bad') }
      if (v.pin && !/^[0-9]{4,8}$/.test(v.pin)) return p.say('Mã PIN cần 4 đến 8 chữ số.', 'bad')
      if (v.pin && !confirm('Đổi mã PIN của booth? Nhân viên phải dùng PIN mới để vào Admin.')) return
      const value = {
        idleResetSec: v.idle, album: { originals: v.originals },
        camera: { autoDetect: v.autoDetect, mirrorLiveView: v.mirror, rotate: Number(v.rotate), ...('webcam' in v ? { webcamDeviceId: v.webcam } : {}) },
        ...(v.kiosk !== s.kiosk ? { kiosk: v.kiosk } : {}), ...(v.pin ? { adminPin: v.pin } : {})
      }
      const share = { enabled: v.share, port: v.port, wifiName: v.wifi, qrSource: v.qr, ...(v.qr === 'web' && 'webDays' in v ? { webKeepDays: v.webDays } : {}), ...(v.wifiPw ? { wifiPassword: v.wifiPw } : {}) }
      // Đụng vào chia sẻ QR là mở lại trang tải ảnh, nên chỉ gửi khi có đổi.
      if (v.wifiPw || v.share !== s.share.enabled || v.port !== s.share.port || v.wifi !== s.share.wifiName || v.qr !== (s.share.qrSource || 'local') || (v.qr === 'web' && 'webDays' in v && v.webDays !== (s.share.webKeepDays || 0))) value.share = share
      p.run('Đang lưu…', async () => { const r = await ask(getBooth(), 'settings.save', { value }); await load(); return r.message })
    }
    bar.querySelector('[data-restart]').onclick = () => {
      const b = getBooth()
      if (confirm(b.status.busy ? 'Khách đang ở màn chụp. Mở lại app sẽ huỷ lượt chụp đó. Vẫn làm?' : 'Tắt và mở lại RonBooth trên booth?')) p.run('Đang gửi lệnh…', async () => (await ask(b, 'app.restart', { force: b.status.busy })).message)
    }
    w.append(f, bar)
    p.body.replaceChildren(w)
  }
  p.open = () => p.run('Đang đọc cài đặt…', load)
  return p
}

/** Thông số chụp, nằm trong mục Tổng quan. */
function cameraProps(getBooth) {
  const p = panel(getBooth)
  const draw = props => {
    const wb = props.find(x => x.key === 'wb')
    const f = el1('<div class="form"></div>')
    // Ô Kelvin chỉ có tác dụng khi cân bằng trắng là "Nhiệt độ màu".
    for (const x of props.filter(x => PROP[x.key] && (x.key !== 'kelvin' || /nhiệt độ màu|color ?temp|kelvin/i.test(wb ? wb.label : '')))) {
      const list = x.options.map(o => [o.value, o.label])
      if (!list.some(o => o[0] === x.value)) list.unshift([x.value, x.label])
      const l = el1('<label>' + PROP[x.key] + '<select' + (x.writable ? '' : ' disabled') + '>' + options(list, x.value) + '</select></label>')
      l.querySelector('select').onchange = e => p.run('Đang đổi…', async () => {
        try { const r = await ask(getBooth(), 'camera.set', { key: x.key, value: e.target.value }); draw(r.data.props); return r.message } catch (err) { draw(props); throw err }
      })
      f.append(l)
    }
    const mode = props.find(x => x.key === 'mode')
    const note = props.length ? (mode && !/^(M|Manual)$/i.test(mode.label) ? 'Muốn chỉnh cả khẩu độ và tốc độ, xoay nút chế độ trên máy sang M.' : 'Ô mờ là mục máy ảnh không cho đổi ở chế độ hiện tại.') : 'Máy ảnh này không cho đọc thông số qua USB.'
    p.body.replaceChildren(btn(), f, el1('<p class="small">' + note + '</p>'))
  }
  const btn = () => { const x = el1('<p><button>Đọc thông số từ máy ảnh</button></p>'); x.firstChild.onclick = () => p.run('Đang đọc…', async () => draw((await ask(getBooth(), 'camera.props')).data.props)); return x }
  p.body.append(btn())
  return p
}
`
