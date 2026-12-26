// Mục "Ảnh trên web" của trang quản lý: chỗ trống trên NAS, album từng sự kiện và mật khẩu tải tất cả ảnh.
// Chạy trong trình duyệt, dùng chung $(), esc(), call(), askText() với admin-page.mjs.
export const webCss = `
.low{background:#3a1414;color:#ffb3b3;padding:10px 24px}
.albums{display:flex;flex-direction:column;gap:10px;max-width:1080px}.albums .al{background:var(--panel);border-radius:12px;padding:14px 16px;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center}
.albums .al>div:first-child{flex:1;min-width:220px;overflow-wrap:anywhere}
`

export const webJs = String.raw`
const gb = (b) => b >= 1e12 ? (b / 1e12).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' TB' : Math.floor(b / 1e9) + ' GB'
/** Báo ở đầu mọi mục khi ổ đĩa sắp đầy, vì ảnh không tự xoá nữa. */
async function lowDisk(nav) {
  try {
    const d = await call('GET', '/api/admin/disk')
    if (COMPANY && d.low && nav.isConnected) return nav.after($('<div class="low" role="status">Công ty đã dùng ' + size(d.used) + ' / ' + size(d.quota) + ' ảnh trên web. ' + (d.full ? 'Ảnh mới chưa đưa lên web được.' : 'Sắp hết chỗ.') + ' Liên hệ nơi bán phần mềm để thêm dung lượng.</div>').firstChild)
    if (d.low && nav.isConnected) nav.after($('<div class="low" role="status">Ổ đĩa NAS chỉ còn ' + gb(d.free) + '. ' + (d.full ? 'Máy chủ đã ngừng nhận ảnh mới, hãy dọn ổ đĩa.' : 'Hãy dọn bớt hoặc thêm ổ trước khi hết chỗ.') + '</div>').firstChild)
  } catch {}
}
function loadWeb() {
  const app = document.getElementById('app')
  app.innerHTML = ''
  app.append(...head('web').childNodes)
  const main = $('<main><div class="small" role="status">Đang tải…</div></main>').firstChild
  app.append(main)
  showWeb(main)
}
async function showWeb(main) {
  let r
  try { r = await call('GET', '/api/admin/web-events') } catch { main.textContent = 'Chưa tải được, hãy mở lại mục này.'; return }
  if (!main.isConnected) return
  main.innerHTML = COMPANY ? '<div style="margin-bottom:14px">Đã dùng <b>' + size(r.used) + '</b> trên ' + size(r.quota) + '. Ảnh trên web không tự xoá, trừ booth có đặt số ngày giữ ảnh.</div><div class="albums"></div>' : '<div style="margin-bottom:14px;max-width:1080px"><div>Ổ đĩa NAS còn trống <b>' + gb(r.free) + '</b>. Ảnh trên web không tự xoá, trừ booth có đặt số ngày giữ ảnh.</div>'
    + '<div class="small" style="margin-top:4px">Ảnh khách gửi từ điện thoại nằm trong thư mục <code>data/khach-gui</code> trên NAS, chia theo tên sự kiện.</div><div style="margin-top:10px"><a href="/anh" target="_blank" rel="noopener" style="color:var(--acc)">Mở trang quản lý ảnh</a> để xem, tải, xoá ảnh và tạo tài khoản cho khách.</div></div><div class="albums"></div>'
  const list = main.querySelector('.albums')
  if (!r.events.length) list.innerHTML = '<div class="small">Chưa có album sự kiện nào trên web.</div>'
  for (const e of r.events) {
    const url = (r.guestUrl || location.origin) + '/e/' + e.id
    const el = $('<div class="al"><div><b>' + esc(e.title || 'Sự kiện chưa đặt tên') + '</b><div class="small">' + e.count + (e.up ? ' ảnh' : ' lượt chụp') + (e.last ? ' · mới nhất ' + when(e.last) : '') + ' · ' + esc(e.booth) + (e.org ? ' · <span class="tag trial">' + esc(e.org) + '</span>' : '') + '</div></div>'
      + '<span class="tag ' + (e.locked ? 'lic' : 'off') + '">' + (e.locked ? 'Cho tải tất cả, có mật khẩu' : 'Chưa cho tải tất cả') + '</span>'
      + '<div class="acts"><button data-open>Mở album</button><button data-pw>' + (e.locked ? 'Đổi mật khẩu' : 'Đặt mật khẩu tải tất cả') + '</button>' + (e.locked ? '<button data-off>Tắt tải tất cả</button>' : '') + '</div></div>').firstChild
    const set = async (password) => { try { await call('POST', '/api/admin/web-password', { id: e.id, password }) } catch { return } showWeb(main) }
    el.querySelector('[data-open]').onclick = async () => {
      if (e.org) {
        if (!confirm('Album này là ảnh khách của ' + e.org + '. Lần mở này được ghi vào nhật ký mà công ty đó xem được. Mở album?')) return
        try { await call('POST', '/api/admin/web-open', { id: e.id }) } catch { return }
      }
      window.open(url, '_blank', 'noopener')
    }
    el.querySelector('[data-pw]').onclick = async () => { const v = await askText('Mật khẩu để tải tất cả ảnh của "' + (e.title || 'sự kiện') + '" (ít nhất 6 ký tự)', ''); if (v !== null) set(v) }
    if (e.locked) el.querySelector('[data-off]').onclick = () => { if (confirm('Tắt nút tải tất cả ảnh của sự kiện này? Mật khẩu cũ sẽ không dùng được nữa.')) set('') }
    list.append(el)
  }
}
`
