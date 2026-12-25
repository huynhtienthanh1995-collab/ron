// Hình trực tiếp từ máy ảnh của booth trong trang quản lý. Chạy trong trình duyệt, dùng chung với admin-booths.mjs và admin-editor.mjs.
export const liveCss = `
.live{display:flex;flex-direction:column;gap:8px;margin:10px 0;max-width:520px}.live .scr{position:relative;aspect-ratio:3/2;background:#000;border-radius:8px;overflow:hidden}
.live canvas{width:100%;height:100%;object-fit:contain;display:block}.live .note{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:16px;color:var(--muted)}
.lives{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(360px,100%),1fr));gap:16px}.lives .cell{background:var(--panel);border-radius:12px;padding:14px}.lives .live{max-width:none;margin:8px 0 0}
.live .row{display:flex;gap:8px;align-items:center}
.live.big{position:fixed;inset:0;z-index:8;margin:0;max-width:none;padding:12px;background:#000}.live.big .scr{flex:1;min-height:0;aspect-ratio:auto}.live.big .row{justify-content:center}
`

export const liveJs = String.raw`
/** Quên đóng trang thì tự dừng, đỡ nóng máy ảnh và tốn mạng của booth. */
const LIVE_MAX = 30 * 60000

function livePlayer(getBooth) {
  const box = el1('<div class="live"><div class="scr"><canvas></canvas><div class="note" role="status"></div></div><div class="row"><button data-go></button><button data-full>Phóng to</button><span class="small" data-fps></span></div></div>')
  const q = s => box.querySelector(s), canvas = q('canvas'), note = q('.note'), go = q('[data-go]')
  let run = 0
  const paint = text => {
    go.textContent = run ? 'Dừng xem' : 'Xem hình trực tiếp'
    q('[data-full]').hidden = !run
    if (text !== undefined) { note.textContent = text; note.hidden = !text }
  }
  const why = () => {
    const b = getBooth()
    if (!b.online) return 'Booth đang mất kết nối.'
    if (!(b.status.level >= 3)) return 'Booth cần bản RonBooth 0.1.12 trở lên để xem hình trực tiếp.'
    if (!b.status.live && b.canAllow && b.status.level >= 4 && !b.status.refused.includes('live')) return 'Booth chưa cho xem hình trực tiếp. Bật ở mục Booth từ xa, phần Quyền xem từ xa.'
    if (!b.status.live) return 'Booth chưa cho xem hình trực tiếp. Trên booth: Admin, mục Hệ thống, bấm "Cho xem hình trực tiếp" và nhập PIN.'
    return ''
  }
  const zoom = on => { box.classList.toggle('big', on); q('[data-full]').textContent = on ? 'Thu nhỏ' : 'Phóng to' }
  const stop = text => { run = 0; zoom(false); canvas.width = canvas.width; q('[data-fps]').textContent = ''; paint(text || 'Bấm nút bên dưới để xem.') }
  async function start() {
    if (run) return
    const no = why()
    if (no) return paint(no)
    const me = run = Date.now() + Math.random(), began = Date.now()
    paint('Đang mở máy ảnh trên booth…')
    let seq = 0, asked = 0, got = Date.now(), times = []
    // Nhờ booth gửi hình; booth vừa khởi động lại hoặc trang vừa mở lại thì nhờ lần nữa.
    const request = () => {
      asked = Date.now()
      ask(getBooth(), 'live.start').catch(e => { if (run === me) stop(e.message) })
    }
    while (run === me && box.isConnected) {
      if (document.hidden) { await new Promise(r => setTimeout(r, 500)); got = Date.now(); continue }
      if (Date.now() - began > LIVE_MAX) return stop('Đã tự dừng sau 30 phút. Bấm nút bên dưới để xem tiếp.')
      if (!asked || (Date.now() - got > 6000 && Date.now() - asked > 15000)) request()
      const b = getBooth()
      try {
        const r = await fetch('/api/admin/booth-live?after=' + seq + '&email=' + encodeURIComponent(b.email) + '&machine=' + encodeURIComponent(b.machine), { headers: { authorization: auth() } })
        if (run !== me) return
        if (r.status === 401 || r.status === 429) { const j = await r.json(); stopBooths(); return login(j.error) }
        if (r.status === 404) return stop((await r.json()).error)
        if (r.status !== 200) { if (Date.now() - got > 6000) paint('Chờ hình từ booth…'); if (!r.ok) await new Promise(x => setTimeout(x, 1000)); continue }
        seq = Number(r.headers.get('x-seq'))
        const turn = Number(r.headers.get('x-rotate')), img = await createImageBitmap(await r.blob())
        if (run !== me) return
        const side = turn === 90 || turn === 270, c = canvas.getContext('2d')
        canvas.width = side ? img.height : img.width; canvas.height = side ? img.width : img.height
        c.translate(canvas.width / 2, canvas.height / 2); c.rotate(turn * Math.PI / 180); c.drawImage(img, -img.width / 2, -img.height / 2)
        img.close()
        got = Date.now()
        times = [...times.filter(t => got - t < 3000), got]
        q('[data-fps]').textContent = times.length > 1 ? Math.round((times.length - 1) * 1000 / (got - times[0])) + ' hình/giây' : ''
        paint('')
      } catch { paint('Mất kết nối, đang thử lại…'); await new Promise(r => setTimeout(r, 1500)) }
    }
  }
  go.onclick = () => run ? stop() : start()
  q('[data-full]').onclick = () => zoom(!box.classList.contains('big'))
  stop()
  return { box, start, stop, lock() { const no = why(); go.disabled = Boolean(no) && !run; if (!run && (no || note.dataset.no)) { paint(no || 'Bấm nút bên dưới để xem.'); note.dataset.no = no } } }
}

/** Mục "Hình trực tiếp": mọi booth cạnh nhau. */
function loadLive() {
  const app = document.getElementById('app')
  app.innerHTML = ''
  app.append(...head('live').childNodes)
  const main = el1('<main><div class="row" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:14px"><button class="pri" data-all>Xem tất cả</button><button data-none>Dừng tất cả</button><span class="small">Không ghi hình lại. Góc màn hình booth hiện biểu tượng máy ảnh nhỏ khi có người xem.</span></div><div class="small" role="status"></div><div class="lives"></div></main>')
  app.append(main)
  const cells = new Map(), grid = main.querySelector('.lives'), msg = main.querySelector('[role=status]')
  main.querySelector('[data-all]').onclick = () => cells.forEach(c => { if (c.b.online && c.b.status.live) c.player.start() })
  main.querySelector('[data-none]').onclick = () => cells.forEach(c => c.player.stop())
  const load = async () => {
    let list
    try { list = (await api('GET', '/api/admin/booths')).booths } catch (e) { msg.textContent = e.message; return }
    if (!main.isConnected) return
    msg.textContent = list.length ? '' : 'Chưa có booth nào bật hỗ trợ từ xa.'
    const seen = new Set()
    for (const b of list) {
      const key = b.email + '|' + b.machine
      seen.add(key)
      let c = cells.get(key)
      if (!c) {
        c = { b, el: el1('<div class="cell"><div data-h></div></div>') }
        c.player = livePlayer(() => c.b)
        c.el.append(c.player.box); grid.append(c.el); cells.set(key, c)
      }
      c.b = b
      c.el.querySelector('[data-h]').innerHTML = '<span class="tag ' + (b.online ? 'lic' : 'off') + '">' + (b.online ? 'Đang kết nối' : 'Mất kết nối') + '</span> <b>' + esc(b.status.name || b.machine) + '</b> <span class="small">' + esc((b.org && !COMPANY ? b.org + ' · ' : '') + (b.owner || b.email)) + (b.status.event ? ' · ' + esc(b.status.event) : '') + (b.status.busy ? ' · Khách đang chụp' : '') + '</span>'
      c.player.lock()
    }
    for (const [key, c] of cells) if (!seen.has(key)) { c.player.stop(); c.el.remove(); cells.delete(key) }
  }
  stopBooths()
  boothTimer = setInterval(load, 3000)
  load()
}
`
