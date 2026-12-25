// Mục "Đặt nhiều booth" của trang quản lý: đặt khung và màn hình chờ một lần rồi gửi tới các booth đã chọn.
// Chạy trong trình duyệt, dùng chung api(), el1(), chooseFile() với admin-editor.mjs. Máy chủ giữ và gửi tới booth, xem presets.mjs.
import { DEFAULT_ACCENT, INK_VERSION, inkOn } from './accent.mjs'
import { WELCOME_VERSION } from './presets.mjs'

export const bulkCss = `
.bulk{display:flex;flex-direction:column;gap:14px;max-width:1080px}.bulk section{background:var(--panel);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:12px}
.bulk .col{display:flex;flex-direction:column;gap:12px}.bulk h3{margin:0;font-size:15px}.bulk .row{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}.bulk label.ck{display:flex;gap:8px;align-items:flex-start}.bulk label.ck input{margin-top:4px}
.bulk .good{color:#5fe39a}.bulk .bad{color:#ff8a8a}.bulk .warn{color:#ffb347}
.bulk .pics{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}.bulk .pic{background:#141418;border:1px solid var(--line);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:6px;min-width:0;overflow-wrap:anywhere}
.bulk .pic img{width:100%;height:150px;object-fit:contain;background:#8d93a5;border-radius:6px}.bulk .pic .wel{background:#000}
.bulk .bt{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 12px;align-items:center;border-top:1px solid var(--line);padding:10px 0}.bulk .bt:first-child{border-top:0}.bulk .bt .res{grid-column:2/-1;overflow-wrap:anywhere}
.bulk input[type=color]{padding:2px;width:60px;height:38px}.bulk .demo{padding:8px 22px;border-radius:999px;font-weight:600}.bulk .mini{padding:2px 9px;font-size:12px;margin-left:4px}.bulk input[type=text],.bulk input[type=date]{width:100%}.bulk .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.bulk .two label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--muted)}
`

export const bulkJs = String.raw`
const WELCOME_VERSION = '${WELCOME_VERSION}'
${inkOn}
const INK_VERSION = '${INK_VERSION}', DEFAULT_ACCENT = '${DEFAULT_ACCENT}'
const hasInk = b => String(b.status.version).localeCompare(INK_VERSION, 'en', { numeric: true }) >= 0
const hasWelcome = b => String(b.status.version).localeCompare(WELCOME_VERSION, 'en', { numeric: true }) >= 0
/** Giữ lại khi chuyển mục, để không mất file đã chọn. */
let bulkMain = null

function loadBulk() {
  const app = document.getElementById('app')
  app.innerHTML = ''
  app.append(...head('bulk').childNodes)
  bulkMain ??= bulkPage()
  app.append(bulkMain.main)
  stopBooths()
  boothTimer = setInterval(bulkMain.load, 3000)
  bulkMain.load()
}

/** Đọc thử một ảnh trước khi gửi: cỡ ảnh và có chỗ trong suốt không. */
async function readPic(file) {
  if (file.size > 20e6) throw new Error('"' + file.name + '" quá lớn (tối đa 20 MB).')
  let img
  try { img = await createImageBitmap(file) } catch { throw new Error('Không đọc được ảnh "' + file.name + '".') }
  const k = Math.min(1, 300 / Math.max(img.width, img.height)), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k))
  const g = c.getContext('2d')
  g.drawImage(img, 0, 0, c.width, c.height)
  const px = g.getImageData(0, 0, c.width, c.height).data
  let clear = false
  for (let i = 3; i < px.length && !clear; i += 4) clear = px[i] < 30
  const r = { file, w: img.width, h: img.height, clear, src: URL.createObjectURL(file) }
  img.close()
  return r
}

function bulkPage() {
  const main = el1('<main><div class="bulk"><div class="small">Chọn khung, hình nền và màu một lần, rồi áp dụng cho các booth đã đánh dấu. Booth đang mất kết nối sẽ tự áp dụng khi có mạng lại. Khung đang có trên booth không bị xoá. Booth có khách đang chụp thì đợi khách chụp xong.</div>'
    + '<section><h3>1. Sự kiện</h3><label class="ck"><input type="radio" name="bev" value="current" checked><span>Sửa sự kiện đang chạy ở từng booth</span></label>'
    + '<label class="ck"><input type="radio" name="bev" value="new"><span>Tạo sự kiện mới và chuyển các booth sang đó<br><span class="small">Các cài đặt khác chép từ sự kiện đang chạy của booth. Booth đã có sự kiện cùng tên và ngày thì dùng lại sự kiện đó.</span></span></label>'
    + '<div class="two" data-new hidden><label>Tên sự kiện<input type="text" data-name maxlength="150"></label><label>Ngày<input type="date" data-date></label></div></section>'
    + '<section><h3>2. Khung</h3><div class="row"><button data-addframe>+ Chọn ảnh khung PNG</button><span class="small">Để trống nếu không đổi khung. Booth tự dò khổ in và ô ảnh.</span></div><div class="pics" data-frames hidden></div>'
    + '<div data-frameopt class="col" hidden><label class="ck"><input type="radio" name="bfr" value="only" checked><span>Khách chỉ thấy các khung này<br><span class="small">Khung cũ vẫn còn trên booth, chỉ bỏ dấu "Dùng" trong sự kiện.</span></span></label>'
    + '<label class="ck"><input type="radio" name="bfr" value="add"><span>Thêm vào các khung sự kiện đang dùng</span></label>'
    + '<label class="ck"><input type="checkbox" data-replace><span>Booth đã có khung trùng tên thì thay ảnh khung đó<br><span class="small">Mọi sự kiện dùng khung đó trên booth đều đổi theo. Không đánh dấu thì thêm thành khung mới.</span></span></label></div></section>'
    + '<section><h3>3. Màn hình chờ</h3><div class="row"><select data-wel aria-label="Màn hình chờ"><option value="keep">Giữ nguyên hình nền</option><option value="set">Đặt hình nền mới</option><option value="default">Về nền mặc định</option></select></div>'
    + '<div data-welset class="col" hidden><div class="small">Hình phủ kín màn hình, phần dư bị cắt. Có booth màn ngang và booth màn dọc thì chọn cả hai hình, rồi chọn hướng màn hình ở từng booth bên dưới.</div><div class="pics" data-welpics></div>'
    + '<div class="two"><label>Làm tối hình (%, 0 = tắt)<input type="number" data-dim min="0" max="80" value="40"></label></div><label class="ck"><input type="checkbox" data-hide><span>Ẩn tên sự kiện và lời chào khi hình đã có chữ</span></label></div>'
    + '<div class="two"><label>Lời chào (để trống = giữ nguyên)<input type="text" data-text maxlength="300"></label></div></section>'
    + '<section><h3>4. Màu chủ đạo</h3><div class="row"><select data-col aria-label="Màu chủ đạo"><option value="keep">Giữ nguyên màu</option><option value="set">Đổi màu</option><option value="default">Về màu mặc định</option></select><input type="color" data-color aria-label="Chọn màu" value="' + DEFAULT_ACCENT + '" hidden><span class="demo" data-demo hidden>Chạm để bắt đầu</span></div>'
    + '<div class="small">Dùng cho nút và điểm nhấn trên màn hình khách, cả trang web tải ảnh của các lượt chụp sau. Màu đi theo sự kiện, nên sự kiện tạo mới tại booth vẫn dùng màu mặc định.</div></section>'
    + '<section><div class="row"><h3 style="flex:1">5. Booth</h3><button data-all>Chọn tất cả' + (COMPANY ? '' : ' booth của tôi') + '</button></div><div data-list class="small">Đang tải…</div>'
    + '<div class="two"><label>Booth chưa có mạng thì chờ đến hết ngày<input type="date" data-until></label></div><div class="small">Quá ngày này thì bỏ, để booth không bị đổi nhầm ở sự kiện khác. Khi sửa sự kiện đang chạy, booth đã chuyển sang sự kiện khác cũng không bị đổi.</div>'
    + '<div class="row"><button class="pri" data-go>Áp dụng</button><span class="small" data-msg role="status"></span></div></section></div></main>')
  const q = s => main.querySelector(s), pick = n => q('input[name=' + n + ']:checked').value
  const keyOf = b => b.email + '|' + b.machine
  let frames = [], wel = { wide: null, tall: null }, booths = [], running = false
  const rows = new Map()
  const say = (t, cls) => { const m = q('[data-msg]'); m.textContent = t; m.className = 'small ' + (cls || '') }
  /** Ngày hôm nay cộng thêm n ngày, theo giờ Việt Nam. */
  const today = n => new Date(Date.now() + (7 + n * 24) * 3600000).toISOString().slice(0, 10)
  // Hạn chờ: sự kiện mới thì đến hết ngày sự kiện, còn lại 2 ngày; người dùng đã chọn thì giữ nguyên.
  let picked = false
  const until = q('[data-until]')
  const setUntil = () => { if (!picked) { const d = q('[data-date]').value; until.value = pick('bev') === 'new' && d >= today(0) ? d : today(2) } }
  until.min = today(0)
  until.oninput = () => { picked = Boolean(until.value) }
  q('[data-date]').value = today(0)
  q('[data-date]').onchange = setUntil

  const free = p => p && URL.revokeObjectURL(p.src)
  function drawPics() {
    const f = q('[data-frames]')
    f.hidden = q('[data-frameopt]').hidden = !frames.length
    f.replaceChildren(...frames.map(p => {
      const c = el1('<div class="pic"><img alt="" src="' + p.src + '"><b>' + esc(p.name) + '</b><span class="small">' + p.w + ' x ' + p.h + '</span><button>Bỏ</button></div>')
      c.querySelector('button').onclick = () => { if (running) return; free(p); frames = frames.filter(x => x !== p); drawPics() }
      return c
    }))
    const on = q('[data-wel]').value === 'set', dim = Math.min(80, Math.max(0, Number(q('[data-dim]').value) || 0))
    q('[data-welset]').hidden = !on
    q('[data-welpics]').replaceChildren(...[['wide', 'Hình cho màn ngang'], ['tall', 'Hình cho màn dọc']].map(([k, label]) => {
      const p = wel[k], c = el1('<div class="pic"><b>' + label + '</b>' + (p ? '<img class="wel" alt="" style="filter:brightness(' + (1 - dim / 100) + ')" src="' + p.src + '"><span class="small">' + p.w + ' x ' + p.h + '</span>' : '')
        + '<button data-a>' + (p ? 'Đổi hình' : 'Chọn hình (JPG, PNG)') + '</button>' + (p ? '<button data-d>Bỏ</button>' : '') + '</div>')
      c.querySelector('[data-a]').onclick = async () => {
        const [file] = await chooseFile('image/png,image/jpeg')
        if (!file || running) return
        try { const n = await readPic(file); free(wel[k]); wel[k] = n; say('') } catch (e) { say(e.message, 'bad') }
        drawPics()
      }
      if (p) c.querySelector('[data-d]').onclick = () => { if (running) return; free(p); wel[k] = null; drawPics() }
      return c
    }))
    drawRows()
  }
  q('[data-addframe]').onclick = async () => {
    const files = await chooseFile('image/png', true), bad = []
    if (running) return
    for (const file of files) {
      try {
        const p = await readPic(file)
        p.name = file.name.replace(/\.png$/i, '').trim().slice(0, 80) || 'Khung mới'
        if (!p.clear) { free(p); throw new Error('"' + file.name + '" không có chỗ trong suốt để đặt ảnh.') }
        if (frames.some(x => x.name === p.name)) { free(p); throw new Error('Đã có khung tên "' + p.name + '" trong danh sách.') }
        frames.push(p)
      } catch (e) { bad.push(e.message) }
    }
    say(bad.join(' '), 'bad')
    drawPics()
  }
  main.querySelectorAll('input[name=bev]').forEach(i => i.onchange = () => { q('[data-new]').hidden = pick('bev') !== 'new'; setUntil() })
  setUntil()
  q('[data-wel]').onchange = q('[data-dim]').onchange = drawPics

  const color = () => ({ keep: '', set: q('[data-color]').value, default: DEFAULT_ACCENT })[q('[data-col]').value]
  const drawColor = () => {
    const c = color(), d = q('[data-demo]')
    q('[data-color]').hidden = q('[data-col]').value !== 'set'
    d.hidden = !c
    if (c) { d.style.background = c; d.style.color = inkOn(c) }
    drawRows()
  }
  q('[data-col]').onchange = q('[data-color]').oninput = drawColor
  const wantsWelcome = () => q('[data-wel]').value !== 'keep'
  const twoPics = () => q('[data-wel]').value === 'set' && wel.wide && wel.tall
  function drawRows() {
    const box = q('[data-list]')
    if (!booths.length) { box.className = 'small'; box.textContent = 'Chưa có booth nào bật hỗ trợ từ xa.'; rows.clear(); return }
    if (!rows.size) box.replaceChildren()
    box.className = ''
    const seen = new Set()
    for (const b of booths) {
      const key = keyOf(b)
      seen.add(key)
      let r = rows.get(key)
      if (!r) {
        r = { el: el1('<div class="bt"><input type="checkbox"><div data-n></div><select aria-label="Hướng màn hình" hidden><option value="">Hướng màn hình?</option><option value="wide">Màn ngang</option><option value="tall">Màn dọc</option></select><div class="res small" role="status"></div></div>') }
        const sel = r.el.querySelector('select')
        try { sel.value = localStorage.getItem('huong|' + key) || '' } catch {}
        sel.onchange = () => { try { localStorage.setItem('huong|' + key, sel.value) } catch {} }
        rows.set(key, r); box.append(r.el)
      }
      r.b = b
      const ck = r.el.querySelector('input'), old = !(b.status.level >= 2) ? '0.1.10' : wantsWelcome() && !hasWelcome(b) ? WELCOME_VERSION : ''
      ck.disabled = running
      ck.setAttribute('aria-label', b.status.name || b.machine)
      r.el.querySelector('select').hidden = !twoPics()
      r.el.querySelector('select').disabled = running
      r.el.querySelector('[data-n]').innerHTML = '<span class="tag ' + (b.online ? 'lic' : 'off') + '">' + (b.online ? 'Đang kết nối' : 'Mất kết nối') + '</span> <b>' + esc(b.status.name || b.machine) + '</b> <span class="small">' + esc((b.org && !COMPANY ? b.org + ' · ' : '') + (b.owner || b.email)) + (b.status.event ? ' · ' + esc(b.status.event) : '') + ' · v' + esc(b.status.version)
        + (b.status.busy ? ' · Khách đang chụp' : '') + '</span>' + (old ? ' <span class="small warn">' + (old === WELCOME_VERSION ? 'Hình nền' : 'Khung và hình nền') + ' chỉ đổi được khi app lên bản ' + old + '.</span>' : '') + (color() && inkOn(color()) !== '#fff' && !hasInk(b) ? ' <span class="small warn">App cũ hơn ' + INK_VERSION + ' chỉ có chữ trắng, nên màu nhạt sẽ được làm đậm hơn cho dễ đọc.</span>' : '')
      const p = b.preset, out = r.el.querySelector('.res'), sig = JSON.stringify(p)
      if (sig === r.sig) continue
      r.sig = sig
      out.replaceChildren()
      if (!p) continue
      const live = p.state === 'waiting' || p.state === 'running'
      out.append(el1('<span class="' + ({ done: 'good', failed: 'bad', expired: 'bad' }[p.state] || (live ? 'warn' : '')) + '">' + esc(p.text) + '</span>'), el1('<span> · ' + when(p.at) + ' · ' + esc(p.what) + ' </span>'))
      const act = (label, url) => {
        const x = el1('<button class="mini">' + label + '</button>')
        x.onclick = async () => { x.disabled = true; try { await api('POST', url, { email: b.email, machine: b.machine }) } catch (e) { say(e.message, 'bad') } load() }
        out.append(x)
      }
      if (live) act('Huỷ', '/api/admin/preset-cancel')
      if (p.retry) act('Thử lại', '/api/admin/preset-retry')
    }
    for (const [key, r] of rows) if (!seen.has(key)) { r.el.remove(); rows.delete(key) }
  }
  async function load() {
    let list
    try { list = (await api('GET', '/api/admin/booths')).booths } catch (e) { if (!running) say(e.message, 'bad'); return }
    booths = list
    drawRows()
  }
  q('[data-all]').onclick = () => {
    const all = [...rows.values()].filter(r => COMPANY || !r.b.org).map(r => r.el.querySelector('input')).filter(i => !i.disabled), on = all.some(i => !i.checked)
    all.forEach(i => { i.checked = on })
  }

  /** Tải ảnh lên máy chủ một lần, rồi máy chủ tự gửi tới từng booth. */
  async function apply(list, job, pics, until) {
    const files = [...pics.frames, pics.wide, pics.tall].filter(Boolean), ids = new Map()
    for (const [i, p] of files.entries()) {
      say('Đang tải ảnh lên máy chủ ' + (i + 1) + '/' + files.length + '…')
      ids.set(p, (await api('POST', '/api/admin/preset-file', p.file)).id)
    }
    job.frames = pics.frames.map(p => ({ file: ids.get(p), name: p.name }))
    job.wide = ids.get(pics.wide) || ''
    job.tall = ids.get(pics.tall) || ''
    await api('POST', '/api/admin/presets', { booths: list.map(r => ({ email: r.b.email, machine: r.b.machine, screen: r.el.querySelector('select').value })), job, until })
  }

  q('[data-go]').onclick = async () => {
    const list = [...rows.values()].filter(r => r.el.querySelector('input').checked)
    const w = q('[data-wel]').value, dim = q('[data-dim]'), name = q('[data-name]').value.trim(), date = q('[data-date]').value, until = q('[data-until]').value
    const job = { event: pick('bev') === 'new' ? { name, date } : null, only: pick('bfr') === 'only', replace: q('[data-replace]').checked, welcome: w, dim: Number(dim.value), hide: q('[data-hide]').checked, text: q('[data-text]').value.trim(), accent: color() }
    const pics = { frames: [...frames], ...(w === 'set' ? wel : {}) }
    if (job.event && (!name || !date)) return say('Nhập tên và ngày của sự kiện mới.', 'bad')
    if (w === 'set' && !wel.wide && !wel.tall) return say('Chọn hình nền cho màn hình chờ.', 'bad')
    if (w === 'set' && (dim.value === '' || !dim.checkValidity())) return say('Độ tối của hình nền từ 0 đến 80, số nguyên.', 'bad')
    if (!job.event && !frames.length && w === 'keep' && !job.text && !job.accent) return say('Chưa có gì để áp dụng: chọn khung, màu hoặc đổi màn hình chờ.', 'bad')
    if (!list.length) return say('Đánh dấu ít nhất một booth.', 'bad')
    if (twoPics() && list.some(r => !r.el.querySelector('select').value)) return say('Chọn hướng màn hình cho từng booth đã đánh dấu.', 'bad')
    if (!until || until < today(0)) return say('Chọn ngày hết hạn chờ từ hôm nay trở đi.', 'bad')
    const off = list.filter(r => !r.b.online).length, over = list.filter(r => r.b.preset && ['waiting', 'running'].includes(r.b.preset.state)).length
    if (!confirm('Áp dụng cho ' + list.length + ' booth: ' + list.map(r => (r.b.status.name || r.b.machine) + ' (' + ((!COMPANY && r.b.org) || r.b.owner || r.b.email) + ')').join(', ') + '?'
      + (off ? ' ' + off + ' booth đang mất kết nối sẽ tự áp dụng khi có mạng lại, chờ đến hết ngày ' + until.split('-').reverse().join('/') + '.' : '') + (over ? ' Cài đặt đang chờ của ' + over + ' booth sẽ bị thay.' : ''))) return
    running = true
    main.querySelectorAll('section button,section input,section select').forEach(x => { x.disabled = true })
    try {
      await apply(list, job, pics, until)
      for (const r of list) r.el.querySelector('input').checked = false
      say('Máy chủ đã nhận. Bạn đóng trang này được, kết quả hiện ở từng booth.', 'good')
    } catch (e) { say(e.message, 'bad') }
    running = false
    main.querySelectorAll('section button,section input,section select').forEach(x => { x.disabled = false })
    load()
  }
  drawPics()
  return { main, load }
}
`
