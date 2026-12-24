// Trang để khách chọn ảnh trong điện thoại gửi lên booth. Ảnh được thu nhỏ ngay trên điện thoại (cạnh dài 2400 px, JPEG)
// nên gửi nhanh bằng 4G, và ảnh HEIC của iPhone cũng thành JPEG.
import { esc, shell } from './album-page.mjs'

/** a: { id, title, accent, left } */
export function uploadPage(a, nonce) {
  const body = `<h1>${esc(a.title || 'Gửi ảnh để in')}</h1>
<p id="how" data-left="${a.left}">${a.left > 0 ? `Chọn ${a.left} ảnh trong điện thoại để in tại quầy chụp.` : 'Đã đủ ảnh. Mời bạn xem trên màn hình quầy chụp.'}</p>
<input class="pick" id="f" type="file" accept="image/*"${a.left > 1 ? ' multiple' : ''}${a.left > 0 ? '' : ' disabled'}>
<label class="btn main" id="go" for="f"${a.left > 0 ? '' : ' hidden'}>Chọn ảnh</label>
<p id="st" role="status"></p><div class="sent" id="th"></div>
<p class="foot">Ảnh bạn gửi được lưu lại trong kho ảnh của sự kiện.</p>`
  return shell(a.title || 'Gửi ảnh để in', a.accent, body, `<script nonce="${nonce}">(${client})(${JSON.stringify(a.id)})</script>`)
}

/** Chạy trên điện thoại của khách. */
function client(id) {
  const $ = (s) => document.getElementById(s)
  const pick = $('f')
  let left = Number($('how').dataset.left)
  let sent = 0
  const say = (t) => ($('st').textContent = t)
  function show() {
    $('how').textContent = left > 0 ? 'Chọn ' + (sent ? 'thêm ' : '') + left + ' ảnh trong điện thoại để in tại quầy chụp.' : 'Đã đủ ảnh. Mời bạn xem trên màn hình quầy chụp.'
    pick.multiple = left > 1
    pick.disabled = left <= 0
    $('go').hidden = left <= 0
  }
  function shrink(file) {
    return new Promise((ok, bad) => {
      const u = URL.createObjectURL(file)
      const i = new Image()
      i.onload = () => {
        const k = Math.min(1, 2400 / Math.max(i.naturalWidth, i.naturalHeight))
        const c = document.createElement('canvas')
        c.width = Math.max(1, Math.round(i.naturalWidth * k))
        c.height = Math.max(1, Math.round(i.naturalHeight * k))
        const g = c.getContext('2d')
        // Ảnh nền trong suốt (PNG) sang JPEG sẽ thành nền đen nếu không tô trắng trước.
        g.fillStyle = '#fff'
        g.fillRect(0, 0, c.width, c.height)
        g.drawImage(i, 0, 0, c.width, c.height)
        URL.revokeObjectURL(u)
        c.toBlob((b) => (b ? ok(b) : bad(new Error('Không đọc được ảnh này.'))), 'image/jpeg', 0.9)
      }
      i.onerror = () => bad(new Error('Không đọc được ảnh này, hãy chọn ảnh khác.'))
      i.src = u
    })
  }
  async function send(blob) {
    const key = Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('')
    for (let n = 0; ; n++) {
      let r = null
      let j = {}
      try {
        r = await fetch('/u/' + id + '?k=' + key, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob })
        j = await r.json()
      } catch (e) {
        r = null
      }
      if (r && r.ok) return j.left
      if (r && typeof j.left === 'number') left = j.left
      // Mạng chập chờn hoặc máy chủ bận: gửi lại đúng ảnh đó.
      if (n < 3 && (!r || r.status >= 500)) await new Promise((done) => setTimeout(done, 1500 * (n + 1)))
      else throw new Error((r && j.error) || 'Mạng yếu, hãy thử lại.')
    }
  }
  pick.onchange = async () => {
    const files = [...pick.files].slice(0, left)
    const extra = pick.files.length - files.length
    pick.value = ''
    pick.disabled = true
    $('go').hidden = true
    let problem = ''
    for (const [i, f] of files.entries()) {
      say(files.length > 1 ? 'Đang gửi ảnh ' + (i + 1) + '/' + files.length + '…' : 'Đang gửi ảnh…')
      try {
        const b = await shrink(f)
        left = await send(b)
        sent++
        const t = document.createElement('img')
        t.src = URL.createObjectURL(b)
        t.alt = 'Ảnh đã gửi ' + sent
        $('th').append(t)
      } catch (e) {
        problem = e.message
        break
      }
    }
    say((sent ? 'Đã gửi ' + sent + ' ảnh. ' : '') + (problem || (extra > 0 ? 'Khung này không cần thêm ảnh nên các ảnh còn lại không được gửi.' : '')))
    show()
  }
  // Trình duyệt giữ trang cũ khi bấm quay lại: tải lại để biết còn thiếu mấy ảnh.
  addEventListener('pageshow', (e) => e.persisted && location.reload())
}
