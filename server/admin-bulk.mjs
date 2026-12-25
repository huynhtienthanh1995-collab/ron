// Mục "Đặt nhiều booth" của trang quản lý: đặt khung và màn hình chờ một lần rồi gửi tới các booth đã chọn.
// Chạy trong trình duyệt, dùng chung ask(), upload(), form(), chooseFile() với admin-editor.mjs. Chỉ dùng các lệnh booth đã có sẵn.
export const bulkCss = `
.bulk{display:flex;flex-direction:column;gap:14px;max-width:1080px}.bulk section{background:var(--panel);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:12px}
.bulk .col{display:flex;flex-direction:column;gap:12px}.bulk h3{margin:0;font-size:15px}.bulk .row{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}.bulk label.ck{display:flex;gap:8px;align-items:flex-start}.bulk label.ck input{margin-top:4px}
.bulk .good{color:#5fe39a}.bulk .bad{color:#ff8a8a}.bulk .warn{color:#ffb347}
.bulk .pics{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}.bulk .pic{background:#141418;border:1px solid var(--line);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:6px;min-width:0;overflow-wrap:anywhere}
.bulk .pic img{width:100%;height:150px;object-fit:contain;background:#8d93a5;border-radius:6px}.bulk .pic .wel{background:#000}
.bulk .bt{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 12px;align-items:center;border-top:1px solid var(--line);padding:10px 0}.bulk .bt:first-child{border-top:0}.bulk .bt .res{grid-column:2/-1;overflow-wrap:anywhere}
.bulk input[type=text],.bulk input[type=date]{width:100%}.bulk .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}.bulk .two label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--muted)}
`

export const bulkJs = String.raw`
/** Bản app đầu tiên có hình nền màn hình chờ. */
const WELCOME_VERSION = '0.1.22'
const hasWelcome = b => String(b.status.version).localeCompare(WELCOME_VERSION, 'en', { numeric: true }) >= 0
/** Số booth làm cùng lúc: mỗi booth đang giữ một file trong bộ nhớ máy chủ. */
const BULK_AT_ONCE = 3
/** Giữ lại khi chuyển mục, để không mất file đã chọn và kết quả đang chạy. */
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
  const main = el1('<main><div class="bulk"><div class="small">Chọn khung và hình nền một lần, rồi áp dụng cho các booth đã đánh dấu. Khung đang có trên booth không bị xoá. Khách đang chụp vẫn chụp tiếp như cũ, lượt sau mới đổi.</div>'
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
    + '<section><div class="row"><h3 style="flex:1">4. Booth</h3><button data-all>Chọn tất cả</button></div><div data-list class="small">Đang tải…</div>'
    + '<div class="row"><button class="pri" data-go>Áp dụng</button><span class="small" data-msg role="status"></span></div></section></div></main>')
  const q = s => main.querySelector(s), pick = n => q('input[name=' + n + ']:checked').value
  const keyOf = b => b.email + '|' + b.machine
  let frames = [], wel = { wide: null, tall: null }, booths = [], running = false
  const rows = new Map()
  /** Khung đã gửi xong tới từng booth trong lần mở trang này, để bấm lại không thêm trùng. Khoá: booth → Map(file → mã khung). */
  const sent = new Map()
  /** Khung của sự kiện đang chạy trước khi gửi, giữ tới khi trả lại xong. Khoá: booth → { event, templates }. */
  const before = new Map()
  const say = (t, cls) => { const m = q('[data-msg]'); m.textContent = t; m.className = 'small ' + (cls || '') }
  q('[data-date]').value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)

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
  main.querySelectorAll('input[name=bev]').forEach(i => i.onchange = () => { q('[data-new]').hidden = pick('bev') !== 'new' })
  q('[data-wel]').onchange = q('[data-dim]').onchange = drawPics

  const cannot = b => !b.online ? 'Đang mất kết nối.' : !(b.status.level >= 2) ? 'Cần cập nhật app trước.' : ''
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
        r = { el: el1('<div class="bt"><input type="checkbox"><div data-n></div><select aria-label="Hướng màn hình" hidden><option value="">Hướng màn hình?</option><option value="wide">Màn ngang</option><option value="tall">Màn dọc</option></select><div class="res small" role="status"></div></div>'), busy: false }
        const sel = r.el.querySelector('select')
        try { sel.value = localStorage.getItem('huong|' + key) || '' } catch {}
        sel.onchange = () => { try { localStorage.setItem('huong|' + key, sel.value) } catch {} }
        rows.set(key, r); box.append(r.el)
      }
      r.b = b
      const no = cannot(b), ck = r.el.querySelector('input')
      ck.disabled = running || Boolean(no)
      if (no && !running) ck.checked = false
      ck.setAttribute('aria-label', b.status.name || b.machine)
      r.el.querySelector('select').hidden = !twoPics()
      r.el.querySelector('select').disabled = running
      r.el.querySelector('[data-n]').innerHTML = '<span class="tag ' + (b.online ? 'lic' : 'off') + '">' + (b.online ? 'Đang kết nối' : 'Mất kết nối') + '</span> <b>' + esc(b.status.name || b.machine) + '</b> <span class="small">' + esc(b.owner || b.email) + (b.status.event ? ' · ' + esc(b.status.event) : '') + ' · v' + esc(b.status.version)
        + (b.status.busy ? ' · Khách đang chụp' : '') + '</span>' + (no ? ' <span class="small warn">' + no + '</span>' : wantsWelcome() && !hasWelcome(b) ? ' <span class="small warn">Bản cũ hơn ' + WELCOME_VERSION + ', chưa đổi được hình nền.</span>' : '')
    }
    for (const [key, r] of rows) if (!seen.has(key) && !r.busy) { r.el.remove(); rows.delete(key) }
  }
  async function load() {
    let list
    try { list = (await api('GET', '/api/admin/booths')).booths } catch (e) { if (!running) say(e.message, 'bad'); return }
    booths = list
    drawRows()
  }
  q('[data-all]').onclick = () => {
    const all = [...rows.values()].map(r => r.el.querySelector('input')).filter(i => !i.disabled), on = all.some(i => !i.checked)
    all.forEach(i => { i.checked = on })
  }

  /** Làm trọn một booth. Chuẩn bị xong hết mới chuyển sự kiện, nên lỗi giữa chừng thì khách vẫn thấy sự kiện cũ. */
  async function apply(r, job, step) {
    const get = () => r.b, key = keyOf(r.b), notes = []
    step('Đang xem khung và sự kiện trên booth…')
    let d = (await ask(get(), 'event.list')).data
    // Lần trước đứt giữa chừng: trả lại khung của sự kiện đang chạy trước đã.
    const restore = async () => {
      const o = before.get(key)
      if (!o) return
      if (o.templates.length && d.events.some(e => e.id === o.event)) await ask(get(), 'event.templates', { event: o.event, templates: o.templates })
      before.delete(key)
    }
    if (before.has(key)) { await restore(); d = (await ask(get(), 'event.list')).data }
    const running_ = d.events.find(e => e.id === d.current)
    let target = running_
    if (job.event) {
      target = d.events.find(e => e.name === job.event.name && e.date === job.event.date)
      if (!target) {
        step('Đang tạo sự kiện…')
        // Bỏ link album của sự kiện cũ, kẻo khách mới mở nhầm album của khách trước.
        const { data } = await ask(get(), 'event.save', { event: '', copyOf: running_ ? running_.id : '', value: { ...job.event, albumUrl: '' } })
        target = { id: data.id, name: job.event.name, templateIds: running_ ? running_.templateIds : d.templates.map(t => t.id) }
      }
    }
    if (!target) throw new Error('Booth chưa chọn sự kiện đang chạy.')
    const info = (await ask(get(), 'event.get', { event: target.id })).data
    const welcome = job.welcome && info.welcome !== undefined
    if (job.welcome && !welcome) {
      if (!job.frames.length && !job.event && !job.text) throw new Error('Booth cần bản ' + WELCOME_VERSION + ' trở lên để đổi hình nền. Bấm "Cập nhật app" ở mục Booth từ xa.')
      notes.push('chưa đổi hình nền vì booth cần bản ' + WELCOME_VERSION + ' trở lên')
    }

    if (job.frames.length) {
      if (!sent.has(key)) sent.set(key, new Map())
      const have = sent.get(key), ids = [], keep = target.templateIds
      // Booth tự thêm khung mới vào sự kiện đang chạy, nên nhớ lại để trả về như cũ.
      if (running_) before.set(key, { event: running_.id, templates: running_.templateIds })
      try {
        for (const [i, f] of job.frames.entries()) {
          step('Đang gửi khung ' + (i + 1) + '/' + job.frames.length + '…')
          let id = have.get(f.file)
          if (!id || !d.templates.some(t => t.id === id)) {
            const old = job.replace && d.templates.find(t => t.name === f.name)
            await ask(get(), 'template.overlay', { template: old ? old.id : '', name: f.name, file: await upload(get(), f.file) })
            const had = new Set(d.templates.map(t => t.id))
            d = (await ask(get(), 'event.list')).data
            id = old ? old.id : (d.templates.find(t => !had.has(t.id)) || {}).id
            if (!id) throw new Error('Không thấy khung "' + f.name + '" trên booth sau khi gửi.')
            have.set(f.file, id)
          }
          ids.push(id)
        }
      } catch (e) {
        await restore().catch(() => {})
        throw e
      }
      step('Đang chọn khung cho sự kiện…')
      if (target !== running_) await restore()
      await ask(get(), 'event.templates', { event: target.id, templates: job.only ? ids : [...new Set([...keep, ...ids])] })
      before.delete(key)
      notes.unshift(d.templates.filter(t => ids.includes(t.id)).map(t => t.name + ' (' + t.paper + ', ' + t.slots + ' ảnh)').join(', '))
    }
    if (welcome && job.pics) {
      step('Đang gửi hình nền…')
      const pic = job.pics.wide && job.pics.tall ? job.pics[r.el.querySelector('select').value] : job.pics.wide || job.pics.tall
      await ask(get(), 'event.image', { event: target.id, use: 'welcome', file: await upload(get(), pic.file) })
    }
    const value = { ...(welcome ? (job.pics ? { welcomeDim: job.dim, welcomeHideText: job.hide } : { drop: ['welcome'] }) : {}), ...(job.text ? { welcomeText: job.text } : {}) }
    if (Object.keys(value).length) { step('Đang lưu màn hình chờ…'); await ask(get(), 'event.save', { event: target.id, value }) }
    if (target.id !== d.current) { step('Đang chuyển sự kiện…'); await ask(get(), 'event.select', { event: target.id }) }
    return 'Xong, sự kiện "' + target.name + '"' + (notes.length ? ': ' + notes.join('; ') : '') + '.'
  }

  q('[data-go]').onclick = async () => {
    const list = [...rows.values()].filter(r => r.el.querySelector('input').checked)
    const w = q('[data-wel]').value, dim = q('[data-dim]'), name = q('[data-name]').value.trim(), date = q('[data-date]').value
    const job = { event: pick('bev') === 'new' ? { name, date } : null, frames: [...frames], only: pick('bfr') === 'only', replace: q('[data-replace]').checked,
      welcome: w !== 'keep', pics: w === 'set' ? { ...wel } : null, dim: Number(dim.value), hide: q('[data-hide]').checked, text: q('[data-text]').value.trim() }
    if (job.event && (!name || !date)) return say('Nhập tên và ngày của sự kiện mới.', 'bad')
    if (w === 'set' && !wel.wide && !wel.tall) return say('Chọn hình nền cho màn hình chờ.', 'bad')
    if (w === 'set' && (dim.value === '' || !dim.checkValidity())) return say('Độ tối của hình nền từ 0 đến 80, số nguyên.', 'bad')
    if (!job.event && !frames.length && !job.welcome && !job.text) return say('Chưa có gì để áp dụng: chọn khung hoặc đổi màn hình chờ.', 'bad')
    if (!list.length) return say('Đánh dấu ít nhất một booth.', 'bad')
    if (twoPics() && list.some(r => !r.el.querySelector('select').value)) return say('Chọn hướng màn hình cho từng booth đã đánh dấu.', 'bad')
    if (!confirm('Áp dụng cho ' + list.length + ' booth: ' + list.map(r => (r.b.status.name || r.b.machine) + ' (' + (r.b.owner || r.b.email) + ')').join(', ') + '?')) return
    running = true
    main.querySelectorAll('section button,section input,section select').forEach(x => { x.disabled = true })
    say('Đang gửi tới các booth, đừng đóng trang này…')
    let ok = 0
    const queue = [...list]
    for (const r of list) { r.busy = true; r.el.querySelector('.res').className = 'res small'; r.el.querySelector('.res').textContent = 'Đang chờ tới lượt…' }
    const worker = async () => {
      for (let r; (r = queue.shift());) {
        const out = r.el.querySelector('.res')
        try { out.textContent = await apply(r, job, t => { out.textContent = t }); out.className = 'res small good'; r.el.querySelector('input').checked = false; ok++ }
        catch (e) { out.textContent = 'Chưa xong: ' + e.message; out.className = 'res small bad' }
        r.busy = false
      }
    }
    await Promise.all(Array.from({ length: BULK_AT_ONCE }, worker))
    running = false
    main.querySelectorAll('section button,section input,section select').forEach(x => { x.disabled = false })
    say('Xong ' + ok + '/' + list.length + ' booth.' + (ok < list.length ? ' Booth chưa xong vẫn được đánh dấu, bấm Áp dụng để làm lại.' : ''), ok < list.length ? 'bad' : 'good')
    drawRows()
  }
  drawPics()
  return { main, load }
}
`
