// Mục "Tổng quan sự kiện" của trang quản lý: chạy trong trình duyệt, dùng chung hàm với admin-page.mjs và admin-booths.mjs.
export const statsCss = `
.ev{background:var(--panel);border-radius:12px;margin-bottom:12px;max-width:1080px}
.ev summary{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center;padding:14px 16px;cursor:pointer;list-style:none}.ev summary::-webkit-details-marker{display:none}
.ev summary b{font-size:16px}.ev summary .grow{flex:1;min-width:120px}
.ev .in{padding:0 16px 16px}.ev .nums{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px}.ev .nums div{background:#0d0d10;border-radius:10px;padding:10px 14px;min-width:112px}
.ev .nums span{display:block;color:var(--muted);font-size:12px}.ev .nums b{font-size:24px;font-variant-numeric:tabular-nums}
.ev .wide{overflow-x:auto}.ev td{font-variant-numeric:tabular-nums}.ev td,.ev th{white-space:nowrap}.ev td:first-child{white-space:normal;min-width:150px}
.evdays{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px}.evdays input{color-scheme:dark}.evdays .on{background:var(--acc);border-color:var(--acc);font-weight:600}
.rep{width:min(720px,94vw);max-height:90vh;overflow:auto}.rep h3{font-size:14px;margin:18px 0 8px}.rep .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px}.rep .row b{flex:1 1 220px;font-size:16px}
.rep .hours{display:flex;gap:4px;height:150px}.rep .hours div{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;font-size:11px;color:var(--muted)}
.rep .hours i{width:100%;background:var(--acc);border-radius:3px 3px 0 0;min-height:1px}.rep .hours span{color:#eee}.rep .num{text-align:right}
.evnote{color:#ffb347;font-size:13px;margin-bottom:12px}
`

export const statsJs = String.raw`
const NUMS = [['sessions', 'Lượt chụp'], ['photos', 'Ảnh đã chụp'], ['prints', 'Tờ đã in'], ['gifs', 'GIF, Boomerang'], ['phone', 'Gửi từ điện thoại']]
const vnDay = d => /^\d{4}-\d\d-\d\d$/.test(d) ? d.split('-').reverse().join('/') : d

/** Ngày theo giờ Việt Nam, lùi lại ago ngày. */
const vnToday = (ago = 0) => new Date(Date.now() + 7 * 3600000 - ago * 86400000).toISOString().slice(0, 10)
/** Ngày đang xem; trống là cả sự kiện. */
let statsDay = ''

/** Số của một booth trong ngày. null: không biết, vì app bản cũ hoặc ngày quá xa nên booth không gửi. */
function dayOf(e, day) {
  const none = { sessions: 0, phone: 0, gifs: 0, photos: 0, prints: 0, lastAt: 0 }
  if (!e.days) return e.lastAt < Date.parse(day + 'T00:00:00+07:00') ? none : null
  const d = e.days.find(x => x.day === day)
  if (d) return d
  const cut = e.days.reduce((n, x) => n + x.sessions, 0) < e.sessions
  return cut && (!e.days.length || day < e.days[e.days.length - 1].day) ? null : none
}

/** Đổi số cả sự kiện thành số trong ngày, bỏ sự kiện không có khách ngày đó. Booth chưa tách được ngày thì vẫn hiện, không cộng vào tổng. */
function onDay(groups, day) {
  const from = Date.parse(day + 'T00:00:00+07:00')
  return groups.map(g => {
    const rows = g.rows.map(r => ({ ...r, d: dayOf(r.e, day) }))
    const sum = Object.fromEntries(NUMS.map(([k]) => [k, rows.some(r => r.d) ? rows.reduce((n, r) => n + (r.d ? r.d[k] : 0), 0) : null]))
    return { ...g, rows, sum, unknown: rows.some(r => !r.d), stale: rows.some(r => !r.b.online && r.b.seen < from + 86400000) }
  }).filter(g => g.unknown || NUMS.some(([k]) => g.sum[k] > 0) || (g.live && day === vnToday()))
}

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

/** Số để hiện; null là không biết. */
const vnNum = v => v === null ? '–' : v.toLocaleString('vi-VN')

function eventHtml(g) {
  return '<div class="nums">' + NUMS.map(([k, l]) => '<div><span>' + l + '</span><b>' + vnNum(g.sum[k]) + '</b></div>').join('') + '</div>'
    + (g.unknown ? '<div class="evnote">Booth có dấu – chưa gửi số của ngày này nên chưa được cộng vào tổng. Cập nhật app trên booth đó để xem được, kể cả các ngày trước.</div>' : '')
    + (g.stale ? '<div class="evnote">Có booth đang mất kết nối nên tổng có thể còn thiếu. Số của booth đó là số ở lần kết nối cuối.</div>' : '')
    + '<div class="wide"><table><thead><tr><th>Booth</th>' + NUMS.map(([, l]) => '<th>' + l + '</th>').join('') + '<th>Lượt gần nhất</th></tr></thead><tbody>'
    + g.rows.map(({ b, e, d = e }, i) => '<tr><td><b>' + esc(b.status.name || b.machine) + '</b><br><span class="small">' + (b.online ? (e.current ? 'Đang chạy' : 'Đang chạy sự kiện khác') : '<span style="color:#ffb347">Mất kết nối, số lúc ' + when(b.seen) + '</span>') + '</span>' + (b.status.level >= 6 && b.online && e.days ? '<br><button data-rep="' + i + '" style="margin-top:6px;padding:4px 9px;font-size:13px">Báo cáo</button>' : '') + '</td>'
      + NUMS.map(([k]) => '<td>' + (d ? vnNum(d[k]) : '–') + (k === 'prints' && d === e && e.printLimit > 0 ? ' / ' + vnNum(e.printLimit) : '') + '</td>').join('') + '<td>' + (!d ? '–' : d.lastAt ? when(d.lastAt) : 'Chưa có') + '</td></tr>').join('')
    + '</tbody></table></div>'
}

/** Báo cáo của một booth, hỏi thẳng booth: theo khung ảnh và theo giờ. */
function reportHtml(r) {
  // Số do booth gửi lên: ép về số trước khi ghép vào trang.
  const v = x => Math.max(0, Number(x) || 0)
  const sessions = v(r.sessions), hours = Array.from({ length: 24 }, (_, h) => v((r.byHour || [])[h]))
  const max = Math.max(1, ...hours), used = hours.flatMap((x, h) => x ? [h] : [])
  const shown = used.length ? hours.map((x, h) => [h, x]).slice(used[0], used[used.length - 1] + 1) : []
  const pct = sessions ? Math.round(v(r.printed) / sessions * 100) : 0
  return '<div class="nums">' + [...NUMS.map(([k, l]) => [l, vnNum(v(r[k]))]), ['Lượt có in', vnNum(v(r.printed)) + ' (' + pct + '%)']].map(([l, x]) => '<div><span>' + l + '</span><b>' + x + '</b></div>').join('') + '</div>'
    + (sessions ? '<div class="small">Lượt đầu ' + when(v(r.firstAt)) + ', lượt cuối ' + when(v(r.lastAt)) + '. Khung 2x6 in trên giấy 4x6 cắt đôi nên số tờ giấy thực tế có thể ít hơn.</div>' : '<div class="small">Chưa có lượt chụp nào.</div>')
    + ((r.byTemplate || []).length ? '<h3>Theo khung ảnh</h3><table><thead><tr><th>Khung</th><th>Khổ</th><th class="num">Lượt chụp</th><th class="num">Tờ in</th></tr></thead><tbody>' + r.byTemplate.map(t => '<tr><td>' + esc(t.name) + '</td><td>' + esc(t.paper) + '</td><td class="num">' + vnNum(v(t.sessions)) + '</td><td class="num">' + vnNum(v(t.prints)) + '</td></tr>').join('') + '</tbody></table>' : '')
    + (shown.length ? '<h3>Lượt chụp theo giờ</h3><div class="hours">' + shown.map(([h, x]) => '<div title="' + h + 'h: ' + x + ' lượt"><span>' + (x || '') + '</span><i style="height:' + Math.round(x / max * 110) + 'px"></i>' + h + 'h</div>').join('') + '</div>' : '')
}

function openReport(b, e) {
  const days = [...new Set([...(statsDay ? [statsDay] : []), ...e.days.map(d => d.day)])].sort().reverse()
  const d = el1('<dialog class="ask rep ev"><div class="row"><b>' + esc(b.status.name || b.machine) + ' · ' + esc(e.name) + '</b><select aria-label="Ngày">' + options([['', 'Cả sự kiện'], ...days.map(x => [x, vnDay(x)])], statsDay) + '</select><button data-re>Tải lại</button><button data-c>Đóng</button></div><div class="small" role="status"></div><div data-body></div></dialog>')
  const say = d.querySelector('[role=status]'), body = d.querySelector('[data-body]'), sel = d.querySelector('select')
  let turn = 0
  const get = async () => {
    const mine = ++turn
    say.textContent = 'Đang lấy báo cáo từ booth…'
    body.innerHTML = ''
    try {
      const r = (await ask(b, 'report.get', { event: e.id, day: sel.value })).data
      if (mine !== turn) return
      body.innerHTML = reportHtml(r)
      say.textContent = ''
    } catch (x) { if (mine === turn) say.textContent = x.message }
  }
  sel.onchange = get
  d.querySelector('[data-re]').onclick = get
  d.querySelector('[data-c]').onclick = () => d.close()
  d.onclose = () => { turn++; d.remove() }
  document.body.append(d)
  d.showModal()
  get()
}

function loadStats() {
  const app = document.getElementById('app')
  app.innerHTML = ''
  app.append(...head('stats').childNodes)
  const main = el1('<main><div class="evdays" role="group" aria-label="Chọn ngày"><button data-day="all">Cả sự kiện</button><button data-day="0">Hôm nay</button><button data-day="1">Hôm qua</button><input type="date" aria-label="Ngày cần xem"></div><div class="small" role="status" style="margin-bottom:10px">Đang tải…</div><div data-list></div></main>')
  app.append(main)
  const msg = main.querySelector('[role=status]'), box = main.querySelector('[data-list]'), cards = new Map()
  const pick = main.querySelector('.evdays input'), dayBtns = [...main.querySelectorAll('[data-day]')]
  const valueOf = x => x.dataset.day === 'all' ? '' : vnToday(Number(x.dataset.day))
  let list = null
  const setDay = day => { statsDay = day; draw() }
  dayBtns.forEach(x => { x.onclick = () => setDay(valueOf(x)) })
  pick.onchange = () => setDay(pick.value)
  const load = async () => {
    try { list = (await api('GET', '/api/admin/booths')).booths } catch (e) { msg.textContent = e.message + ' Số bên dưới có thể đã cũ.'; return }
    if (main.isConnected) draw()
  }
  function draw() {
    pick.max = vnToday()
    if (document.activeElement !== pick) pick.value = statsDay
    for (const x of dayBtns) { const on = valueOf(x) === statsDay; x.className = on ? 'on' : ''; x.setAttribute('aria-pressed', on) }
    if (!list) return
    const old = list.filter(b => !b.status.stats).map(b => b.status.name || b.machine)
    const all = groupEvents(list), groups = statsDay ? onDay(all, statsDay) : all
    msg.textContent = !list.length ? 'Chưa có booth nào bật hỗ trợ từ xa.' : (groups.length ? (statsDay ? 'Số của ngày ' + vnDay(statsDay) + ', giờ Việt Nam. Tờ in tính theo ngày in. ' : '') + 'Các booth cùng tài khoản, cùng tên và ngày sự kiện được cộng chung.' : statsDay && all.length ? 'Ngày ' + vnDay(statsDay) + ' không có lượt chụp nào.' : 'Chưa có số liệu.') + (old.length ? ' Cần cập nhật app để có số liệu: ' + old.join(', ') + '.' : '')
    const seen = new Set()
    groups.forEach((g, i) => {
      seen.add(g.key)
      let c = cards.get(g.key)
      if (!c) { c = el1('<details class="ev"><summary></summary><div class="in"></div></details>'); c.open = g.live || i === 0; cards.set(g.key, c) }
      c.querySelector('summary').innerHTML = (g.live ? '<span class="tag lic">Đang chạy</span>' : '') + '<b>' + esc(g.name) + '</b><span class="small grow">' + esc(vnDay(g.date)) + ' · ' + esc(g.owner) + ' · ' + g.rows.length + ' booth</span><span class="small">' + vnNum(g.sum.sessions) + ' lượt · ' + vnNum(g.sum.photos) + ' ảnh · ' + vnNum(g.sum.prints) + ' tờ in</span>'
      // Chỉ vẽ lại khi có đổi, kẻo mất cú bấm "Báo cáo" rơi đúng lúc làm mới.
      const html = eventHtml(g), inside = c.querySelector('.in')
      if (c.drawn !== html) inside.innerHTML = c.drawn = html
      inside.onclick = x => { const t = x.target.closest('[data-rep]'); if (t) { const r = g.rows[Number(t.dataset.rep)]; openReport(r.b, r.e) } }
      if (box.children[i] !== c) box.insertBefore(c, box.children[i] || null)
    })
    for (const [key, c] of cards) if (!seen.has(key)) { c.remove(); cards.delete(key) }
  }
  stopBooths()
  boothTimer = setInterval(load, 5000)
  load()
}
`
