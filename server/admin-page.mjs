// Trang quản lý khách (một file HTML, gọi API bằng mật khẩu quản lý).
export const adminPage = () => `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>RonBooth · Quản lý khách</title>
<style>
:root{--bg:#111114;--panel:#1b1b20;--line:#2c2c33;--muted:#9a9aa5;--acc:#f25500}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:#eee;font:15px/1.45 -apple-system,Segoe UI,Roboto,sans-serif}
header{display:flex;align-items:center;gap:16px;padding:16px 24px;border-bottom:1px solid var(--line)}
header b{color:var(--acc);letter-spacing:.3em;font-size:13px}header h1{font-size:18px;margin:0;flex:1}
main{padding:20px 24px}input,select,button{font:inherit;color:#eee;background:#0d0d10;border:1px solid var(--line);border-radius:8px;padding:7px 10px}
button{background:#26262d;cursor:pointer}button.pri{background:var(--acc);border-color:var(--acc);font-weight:600}button:hover{filter:brightness(1.2)}
.login{max-width:340px;margin:12vh auto;display:flex;flex-direction:column;gap:12px;background:var(--panel);padding:28px;border-radius:16px}
.stats{display:flex;gap:12px;margin-bottom:16px;flex-wrap:wrap}.stat{background:var(--panel);border-radius:12px;padding:12px 16px;min-width:130px}.stat span{display:block;color:var(--muted);font-size:12px}.stat b{font-size:22px}
table{width:100%;border-collapse:collapse;background:var(--panel);border-radius:12px;overflow:hidden}
th,td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{color:var(--muted);font-weight:500;font-size:13px}
.tag{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600}.trial{background:#3a2a10;color:#ffb347}.lic{background:#103a22;color:#5fe39a}.exp{background:#3a1414;color:#ff8a8a}.off{background:#333;color:#aaa}
.small{color:var(--muted);font-size:12px}.acts{display:flex;flex-wrap:wrap;gap:6px}.acts button{padding:4px 9px;font-size:13px}
code{font-size:12px}
</style></head><body>
<div id="app"></div>
<script>
const $ = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d }
const fmt = (t) => t ? new Date(t).toLocaleDateString('vi-VN') : ''
let pw = sessionStorage.getItem('pw') || ''
async function call(method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + pw }, body: body ? JSON.stringify(body) : undefined })
  const j = await r.json()
  if (r.status === 401) { sessionStorage.removeItem('pw'); pw = ''; login('Sai mật khẩu'); throw new Error('401') }
  if (!r.ok) { alert(j.error); throw new Error(j.error) }
  return j
}
function login(err) {
  const app = document.getElementById('app')
  app.innerHTML = '<form class="login"><b style="color:var(--acc);letter-spacing:.3em;font-size:13px">RONBOOTH</b><h2 style="margin:0">Quản lý khách</h2><input type="password" placeholder="Mật khẩu quản lý" autofocus><button class="pri">Vào</button><div class="small" style="color:#ff8a8a">' + (err || '') + '</div></form>'
  app.querySelector('form').onsubmit = (e) => { e.preventDefault(); pw = app.querySelector('input').value; sessionStorage.setItem('pw', pw); load() }
}
function state(c, now) {
  if (c.disabled) return ['off', 'Đã khoá']
  if (c.licenseEnd === 0) return ['lic', 'Vĩnh viễn']
  if (c.licenseEnd) return c.licenseEnd > now ? ['lic', 'Bản quyền đến ' + fmt(c.licenseEnd)] : ['exp', 'Hết hạn ' + fmt(c.licenseEnd)]
  return c.trialEnd > now ? ['trial', 'Dùng thử đến ' + fmt(c.trialEnd)] : ['exp', 'Hết dùng thử ' + fmt(c.trialEnd)]
}
async function act(email, body) { await call('POST', '/api/admin/update', { email, ...body }); load() }
async function load() {
  const { customers, now } = await call('GET', '/api/admin/customers')
  const n = (f) => customers.filter(f).length
  const app = document.getElementById('app')
  app.innerHTML = ''
  app.append($('<header><b>RONBOOTH</b><h1>Quản lý khách</h1><input id="q" placeholder="Tìm email, tên, số điện thoại"><button onclick="sessionStorage.removeItem(\\'pw\\');location.reload()">Thoát</button></header>'))
  const main = document.createElement('main'); app.append(main)
  main.append($('<div class="stats">' + [['Tổng khách', customers.length], ['Đang dùng thử', n(c => !c.disabled && c.licenseEnd == null && c.trialEnd > now)], ['Đã mua', n(c => c.licenseEnd === 0 || c.licenseEnd > now)], ['Hết hạn', n(c => state(c, now)[0] === 'exp')]].map(([l, v]) => '<div class="stat"><span>' + l + '</span><b>' + v + '</b></div>').join('') + '</div>'))
  const t = $('<table><thead><tr><th>Khách</th><th>Trạng thái</th><th>Máy</th><th>Thao tác</th></tr></thead><tbody></tbody></table>').firstChild
  main.append(t)
  const render = (q) => {
    const tb = t.querySelector('tbody'); tb.innerHTML = ''
    for (const c of customers.filter(c => !q || [c.email, c.name, c.phone].join(' ').toLowerCase().includes(q))) {
      const [cls, label] = state(c, now)
      const tr = document.createElement('tr')
      tr.innerHTML = '<td><b>' + (c.name || '') + '</b><br>' + c.email + '<br><span class="small">' + (c.phone || '') + ' · đăng ký ' + fmt(c.createdAt) + '</span></td>'
        + '<td><span class="tag ' + cls + '">' + label + '</span></td>'
        + '<td class="small">' + c.machines.map(m => '<div><code>' + m.code + '</code> · ' + fmt(m.lastSeen) + ' <a href="#" data-rm="' + m.code + '" style="color:#ff8a8a">gỡ</a></div>').join('') + 'Tối đa ' + (c.maxMachines || 1) + ' máy</td>'
        + '<td><div class="acts"><button data-d="30">+1 tháng</button><button data-d="90">+3 tháng</button><button data-d="365">+1 năm</button><button data-p>Vĩnh viễn</button><button data-t>+7 ngày thử</button><button data-m>Số máy</button><button data-r>Thu hồi</button><button data-x>' + (c.disabled ? 'Mở khoá' : 'Khoá') + '</button></div></td>'
      tr.querySelectorAll('[data-d]').forEach(b => b.onclick = () => act(c.email, { licenseDays: Number(b.dataset.d) }))
      tr.querySelector('[data-p]').onclick = () => act(c.email, { permanent: true })
      tr.querySelector('[data-t]').onclick = () => act(c.email, { trialDays: 7 })
      tr.querySelector('[data-r]').onclick = () => confirm('Thu hồi bản quyền, quay về dùng thử?') && act(c.email, { revoke: true })
      tr.querySelector('[data-x]').onclick = () => act(c.email, { disabled: !c.disabled })
      tr.querySelector('[data-m]').onclick = () => { const v = prompt('Số máy tối đa cho tài khoản này', c.maxMachines || 1); if (v) act(c.email, { maxMachines: Number(v) }) }
      tr.querySelectorAll('[data-rm]').forEach(a => a.onclick = (e) => { e.preventDefault(); confirm('Gỡ máy ' + a.dataset.rm + '?') && act(c.email, { removeMachine: a.dataset.rm }) })
      tb.append(tr)
    }
    if (!tb.children.length) tb.innerHTML = '<tr><td colspan="4" class="small">Chưa có khách nào.</td></tr>'
  }
  render('')
  app.querySelector('#q').oninput = (e) => render(e.target.value.toLowerCase())
}
pw ? load().catch(() => {}) : login()
</script></body></html>`
