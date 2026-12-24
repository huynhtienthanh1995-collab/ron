// Mục "Tổng quan sự kiện" của trang quản lý: chạy trong trình duyệt, dùng chung hàm với admin-page.mjs và admin-booths.mjs.
export const statsCss = `
.ev{background:var(--panel);border-radius:12px;margin-bottom:12px;max-width:1080px}
.ev summary{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;padding:14px 16px;cursor:pointer;list-style:none}.ev summary::-webkit-details-marker{display:none}
.ev summary b{font-size:16px}.ev summary .grow{flex:1;min-width:120px}
.ev .in{padding:0 16px 16px}.ev .nums{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px}.ev .nums div{background:#0d0d10;border-radius:10px;padding:10px 14px;min-width:112px}
.ev .nums span{display:block;color:var(--muted);font-size:12px}.ev .nums b{font-size:24px;font-variant-numeric:tabular-nums}
.ev .wide{overflow-x:auto}.ev td{font-variant-numeric:tabular-nums}.ev td,.ev th{white-space:nowrap}.ev td:first-child{white-space:normal;min-width:150px}
.evnote{color:#ffb347;font-size:13px;margin-bottom:12px}
`

export const statsJs = String.raw`
const NUMS = [['sessions', 'Lượt chụp'], ['photos', 'Ảnh đã chụp'], ['prints', 'Tờ đã in'], ['gifs', 'GIF, Boomerang'], ['phone', 'Gửi từ điện thoại']]
const vnDay = d => /^\d{4}-\d\d-\d\d$/.test(d) ? d.split('-').reverse().join('/') : d

/** Gộp các booth chạy cùng một sự kiện: cùng tài khoản, cùng tên và cùng ngày (mỗi booth tự đặt mã sự kiện riêng). */
function groupEvents(list) {
  const map = new Map()
  for (const b of list) for (const e of b.status.stats || []) {
    const key = JSON.stringify([b.email, e.name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase(), e.date])
    if (!map.has(key)) map.set(key, { key, name: e.name, date: e.date, owner: b.owner || b.email, rows: [], live: false, stale: false, lastAt: 0, sum: {} })
    const g = map.get(key)
    g.rows.push({ b, e })
    g.live = g.live || (b.online && e.current)
    g.stale = g.stale || !b.online
    g.lastAt = Math.max(g.lastAt, e.lastAt)
    for (const [k] of NUMS) g.sum[k] = (g.sum[k] || 0) + e[k]
  }
  return [...map.values()].sort((x, y) => Number(y.live) - Number(x.live) || y.date.localeCompare(x.date) || y.lastAt - x.lastAt)
}

function eventHtml(g) {
  const n = v => v.toLocaleString('vi-VN')
  return '<div class="nums">' + NUMS.map(([k, l]) => '<div><span>' + l + '</span><b>' + n(g.sum[k]) + '</b></div>').join('') + '</div>'
    + (g.stale ? '<div class="evnote">Có booth đang mất kết nối nên tổng có thể còn thiếu. Số của booth đó là số ở lần kết nối cuối.</div>' : '')
    + '<div class="wide"><table><thead><tr><th>Booth</th>' + NUMS.map(([, l]) => '<th>' + l + '</th>').join('') + '<th>Lượt gần nhất</th></tr></thead><tbody>'
    + g.rows.map(({ b, e }) => '<tr><td><b>' + esc(b.status.name || b.machine) + '</b><br><span class="small">' + (b.online ? (e.current ? 'Đang chạy' : 'Đang chạy sự kiện khác') : '<span style="color:#ffb347">Mất kết nối, số lúc ' + when(b.seen) + '</span>') + '</span></td>'
      + NUMS.map(([k]) => '<td>' + n(e[k]) + (k === 'prints' && e.printLimit > 0 ? ' / ' + n(e.printLimit) : '') + '</td>').join('') + '<td>' + (e.lastAt ? when(e.lastAt) : 'Chưa có') + '</td></tr>').join('')
    + '</tbody></table></div>'
}

function loadStats() {
  const app = document.getElementById('app')
  app.innerHTML = ''
  app.append(...head('stats').childNodes)
  const main = el1('<main><div class="small" role="status" style="margin-bottom:10px">Đang tải…</div><div data-list></div></main>')
  app.append(main)
  const msg = main.querySelector('[role=status]'), box = main.querySelector('[data-list]'), cards = new Map()
  const load = async () => {
    let list
    try { list = (await api('GET', '/api/admin/booths')).booths } catch (e) { msg.textContent = e.message + ' Số bên dưới có thể đã cũ.'; return }
    if (!main.isConnected) return
    const old = list.filter(b => !b.status.stats).map(b => b.status.name || b.machine)
    const groups = groupEvents(list)
    msg.textContent = !list.length ? 'Chưa có booth nào bật hỗ trợ từ xa.' : (groups.length ? 'Các booth cùng tài khoản, cùng tên và ngày sự kiện được cộng chung.' : 'Chưa có số liệu.') + (old.length ? ' Cần cập nhật app để có số liệu: ' + old.join(', ') + '.' : '')
    const seen = new Set()
    groups.forEach((g, i) => {
      seen.add(g.key)
      let c = cards.get(g.key)
      if (!c) { c = el1('<details class="ev"><summary></summary><div class="in"></div></details>'); c.open = g.live || i === 0; cards.set(g.key, c) }
      c.querySelector('summary').innerHTML = (g.live ? '<span class="tag lic">Đang chạy</span>' : '') + '<b>' + esc(g.name) + '</b><span class="small grow">' + esc(vnDay(g.date)) + ' · ' + esc(g.owner) + ' · ' + g.rows.length + ' booth</span><span class="small">' + g.sum.sessions + ' lượt · ' + g.sum.photos + ' ảnh · ' + g.sum.prints + ' tờ in</span>'
      c.querySelector('.in').innerHTML = eventHtml(g)
      if (box.children[i] !== c) box.insertBefore(c, box.children[i] || null)
    })
    for (const [key, c] of cards) if (!seen.has(key)) { c.remove(); cards.delete(key) }
  }
  stopBooths()
  boothTimer = setInterval(load, 5000)
  load()
}
`
