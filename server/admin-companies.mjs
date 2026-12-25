// Mục "Công ty mua" của trang quản lý, và trang /cong-ty cho người quản trị của công ty mua.
// Chạy trong trình duyệt, dùng chung $(), esc(), fmt(), call(), askText(), head() với admin-page.mjs.
export const companiesCss = `
.cos{display:flex;flex-direction:column;gap:14px;max-width:1080px}.co{background:var(--panel);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:12px}
.co .top{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:center}.co .top b{font-size:17px}.co .top .grow{flex:1}
.co .nums{display:flex;flex-wrap:wrap;gap:10px}.co .nums div{background:#0d0d10;border-radius:10px;padding:10px 14px;min-width:150px}.co .nums span{display:block;color:var(--muted);font-size:12px}.co .nums b{font-size:18px}
.co .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px 24px}.co h3{font-size:14px;margin:0 0 6px}.co .line{padding:5px 0;overflow-wrap:anywhere}
.co .bar{height:6px;border-radius:9px;background:#0d0d10;overflow:hidden;margin-top:6px}.co .bar i{display:block;height:100%;background:var(--acc)}
.colog{max-height:320px;overflow:auto}.colog div{padding:4px 0;overflow-wrap:anywhere}
.newco{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;align-items:end}.newco label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--muted)}
`

export const companiesJs = String.raw`
const size = (b) => b >= 1e9 ? (b / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' GB' : Math.round(b / 1e6) + ' MB'
const orgState = (c, now) => c.disabled ? ['off', 'Đã khoá'] : c.licenseEnd === 0 ? ['lic', 'Vĩnh viễn'] : c.licenseEnd === null ? ['trial', 'Chưa đặt hạn, theo từng tài khoản'] : c.licenseEnd > now ? ['lic', 'Bản quyền đến ' + fmt(c.licenseEnd)] : ['exp', 'Hết hạn ' + fmt(c.licenseEnd)]
const orgNums = (c) => '<div class="nums"><div><span>Số máy</span><b>' + c.machines + ' / ' + c.maxMachines + '</b></div><div style="flex:1;max-width:340px"><span>Ảnh trên web</span><b>' + size(c.used) + ' / ' + c.quotaGb + ' GB</b><div class="bar" style="background:#2c2c33;padding:0;min-width:0"><i style="width:' + Math.min(100, c.quotaGb ? c.used / c.quotaGb / 1e7 : 100) + '%"></i></div></div></div>'
const orgAccounts = (c, tools) => c.accounts.map((a) => '<div class="line"><b>' + esc(a.email) + '</b>' + (a.disabled ? ' <span class="tag off">Đã khoá</span>' : '') + (tools ? ' <a href="#" data-rmacc="' + esc(a.email) + '" class="small" style="color:#ff8a8a">bỏ khỏi công ty</a>' : '')
  + '<div class="small">' + (a.machines.map((m) => '<code>' + esc(m.code) + '</code> · ' + fmt(m.lastSeen)).join('<br>') || 'Chưa có máy nào đăng nhập') + '</div></div>').join('') || '<div class="small">Chưa có tài khoản booth.</div>'
/** "Booth 1: event.save" thành "Booth 1: Sửa sự kiện". Lệnh có tham số thì dùng câu chung. */
const CMD_LOG = { 'printer.enable': 'Bật, tắt in ảnh', 'printer.select': 'Đổi máy in', 'printer.adjust': 'Căn chỉnh máy in', 'printer.test': 'In thử', 'camera.driver': 'Đổi nguồn ảnh' }
const logText = (t) => t.replace(/: ([a-z]+\.[a-zA-Z]+)$/, (all, k) => ': ' + (CMD_LOG[k] || (CMD[k] ? CMD[k]({}) : k)))
const orgLog = (list) => '<div class="colog small">' + (list.map((l) => '<div>' + when(l.at) + ' · <b>' + (l.by === 'owner' ? 'Chủ phần mềm' : esc(l.by)) + '</b> · ' + esc(logText(l.what)) + '</div>').join('') || 'Chưa có thao tác nào.') + '</div>'

/** Mật khẩu tạm chỉ hiện một lần để chép gửi cho công ty. */
function showPassword(r) {
  const d = $('<dialog class="ask"><form method="dialog" style="gap:10px"><b>Gửi thông tin này cho công ty</b><div>Địa chỉ: <code>' + esc(location.origin) + '/cong-ty</code></div><div>Email: <code>' + esc(r.email) + '</code></div><div>Mật khẩu tạm: <code data-p style="font-size:16px">' + esc(r.password) + '</code></div><div class="small">Mật khẩu chỉ hiện lần này. Họ phải đổi ở lần đăng nhập đầu. Bạn cấp lại được bất cứ lúc nào.</div><div class="acts"><button class="pri">Đã chép xong</button></div></form></dialog>').firstChild
  d.onclose = () => d.remove()
  document.body.append(d)
  d.showModal()
}

function loadCompanies() {
  const app = document.getElementById('app')
  app.innerHTML = ''
  app.append(...head('companies').childNodes)
  const main = $('<main><div class="cos"></div></main>').firstChild
  app.append(main)
  showCompanies(main).catch(() => {})
}
async function showCompanies(main) {
  const { companies, now } = await call('GET', '/api/admin/companies')
  if (!main.isConnected) return
  const box = main.querySelector('.cos')
  box.replaceChildren($('<div class="small">Mỗi công ty mua phần mềm có người quản trị đăng nhập ở <code>' + esc(location.origin) + '/cong-ty</code>, chỉ thấy booth, sự kiện và ảnh của công ty họ. Khác với dấu "Máy của công ty" ở mục Khách, dấu đó chỉ dành cho máy của bạn.</div>').firstChild)
  if (viaApp) box.append($('<div class="small">Tạo công ty và cấp lại mật khẩu: mở trang quản lý bằng trình duyệt.</div>').firstChild)
  else {
    const n = $('<form class="co"><b>Thêm công ty</b><div class="newco"><label>Tên công ty<input name="name" maxlength="100" required></label><label>Email người quản trị<input name="adminEmail" type="email" required></label><label>Số máy tối đa<input name="maxMachines" type="number" min="1" max="1000" value="1" required></label><label>Dung lượng ảnh (GB)<input name="quotaGb" type="number" min="0" max="100000" value="20" required></label><button class="pri">Tạo công ty</button></div></form>').firstChild
    n.onsubmit = async (e) => {
      e.preventDefault()
      const v = Object.fromEntries(new FormData(n))
      try { showPassword(await call('POST', '/api/admin/company-create', { ...v, maxMachines: Number(v.maxMachines), quotaGb: Number(v.quotaGb) })) } catch { return }
      showCompanies(main).catch(() => {})
    }
    box.append(n)
  }
  for (const c of companies) {
    const [cls, label] = orgState(c, now)
    const el = $('<section class="co"><div class="top"><b>' + esc(c.name) + '</b><span class="tag ' + cls + '">' + label + '</span><span class="grow"></span><button data-name>Đổi tên</button><button data-lock>' + (c.disabled ? 'Mở khoá' : 'Khoá') + '</button></div>' + orgNums(c)
      + '<div class="acts"><button data-d="30">+1 tháng</button><button data-d="90">+3 tháng</button><button data-d="365">+1 năm</button><button data-perm>Vĩnh viễn</button><button data-rev>Thu hồi</button><button data-max>Số máy</button><button data-quota>Dung lượng ảnh</button></div>'
      + '<div class="two"><div><h3>Tài khoản booth</h3>' + orgAccounts(c, true) + '<button data-addacc style="margin-top:6px">+ Thêm tài khoản booth</button></div>'
      + '<div><h3>Người quản trị</h3>' + (c.admins.map((a) => '<div class="line"><b>' + esc(a.email) + '</b><div class="small">' + (a.lastLogin ? 'Đăng nhập gần nhất ' + when(a.lastLogin) : 'Chưa đăng nhập') + (a.must ? ' · chưa đổi mật khẩu tạm' : '') + '</div>' + (viaApp ? '' : '<div class="acts"><button data-reset="' + esc(a.email) + '">Cấp lại mật khẩu</button><button data-rmadm="' + esc(a.email) + '">Xoá</button></div>') + '</div>').join('') || '<div class="small">Chưa có người quản trị.</div>') + (viaApp ? '' : '<button data-addadm style="margin-top:6px">+ Thêm người quản trị</button>') + '</div></div>'
      + '<details><summary style="cursor:pointer">Nhật ký</summary><div data-log class="small">Đang tải…</div></details></section>').firstChild
    const redo = () => showCompanies(main).catch(() => {})
    const set = async (body) => { try { await call('POST', '/api/admin/company-update', { id: c.id, ...body }) } catch { return } redo() }
    const adm = async (body) => { let r; try { r = await call('POST', '/api/admin/company-admin', { id: c.id, ...body }) } catch { return } if (r.password) showPassword(r); redo() }
    const on = (s, fn) => el.querySelectorAll(s).forEach((x) => { x.onclick = (e) => { e.preventDefault(); fn(x) } })
    const number = async (title, value, key) => { const v = await askText(title, value); if (v !== null && v.trim() !== '') set({ [key]: Number(v) }) }
    on('[data-d]', (x) => set({ licenseDays: Number(x.dataset.d) }))
    on('[data-perm]', () => confirm('Cấp bản quyền vĩnh viễn cho ' + c.name + '?') && set({ permanent: true }))
    on('[data-rev]', () => confirm('Thu hồi bản quyền của ' + c.name + '? Mỗi tài khoản quay về hạn riêng của nó.') && set({ revoke: true }))
    on('[data-lock]', () => (c.disabled || confirm('Khoá ' + c.name + '? Người quản trị bị thoát ngay và mọi booth của họ ngừng dùng được. Link ảnh đã phát cho khách vẫn mở được.')) && set({ disabled: !c.disabled }))
    on('[data-max]', () => number('Số máy tối đa của ' + c.name, c.maxMachines, 'maxMachines'))
    on('[data-quota]', () => number('Dung lượng ảnh trên web của ' + c.name + ' (GB, 0 = không cho đưa ảnh lên)', c.quotaGb, 'quotaGb'))
    on('[data-name]', async () => { const v = await askText('Tên công ty', c.name); if (v !== null) set({ name: v }) })
    on('[data-addacc]', async () => { const v = await askText('Email booth dùng để đăng nhập. Người quản trị của ' + c.name + ' sẽ thấy mọi booth và ảnh của email này từ bây giờ.', '')
      if (!v) return
      let r
      try { r = await call('POST', '/api/admin/company-update', { id: c.id, addAccount: v }) } catch { return }
      if (!r.oldAlbums) return redo()
      const old = await askChoice(v + ' đã có ' + r.oldAlbums + ' album cũ trên web. Cho ' + c.name + ' xem các album đó không? Nếu máy này từng là của bạn hoặc của khách khác thì chọn Không. Ảnh còn nằm trong máy booth thì họ vẫn xem được, nên hãy xoá sự kiện cũ trên máy trước khi giao.', [['no', 'Không, chỉ album mới'], ['yes', 'Cho xem cả album cũ'], ['', 'Huỷ, chưa thêm']])
      if (old) set({ addAccount: v, withOld: old === 'yes' })
    })
    on('[data-rmacc]', (x) => confirm('Bỏ ' + x.dataset.rmacc + ' khỏi ' + c.name + '? Công ty thôi thấy booth và ảnh của tài khoản này, tài khoản quay về hạn riêng.') && set({ removeAccount: x.dataset.rmacc }))
    on('[data-addadm]', async () => { const v = await askText('Email người quản trị mới của ' + c.name, ''); if (v) adm({ action: 'add', email: v }) })
    on('[data-reset]', (x) => confirm('Cấp mật khẩu tạm mới cho ' + x.dataset.reset + '? Mật khẩu cũ hết dùng ngay.') && adm({ action: 'reset', email: x.dataset.reset }))
    on('[data-rmadm]', (x) => confirm('Xoá người quản trị ' + x.dataset.rmadm + '?') && adm({ action: 'remove', email: x.dataset.rmadm }))
    el.querySelector('details').ontoggle = async (e) => {
      if (!e.target.open) return
      try { el.querySelector('[data-log]').innerHTML = orgLog((await call('POST', '/api/admin/company-log', { id: c.id })).log) } catch {}
    }
    box.append(el)
  }
  if (!companies.length) box.append($('<div class="small">Chưa có công ty nào.</div>').firstChild)
}

// ---- Trang /cong-ty ----
function companyLogin(err) {
  const app = document.getElementById('app')
  app.innerHTML = '<form class="login"><b style="color:var(--acc);letter-spacing:.3em;font-size:13px">RONBOOTH</b><h2 style="margin:0">Quản lý booth của công ty</h2><input type="email" name="email" placeholder="Email" autocomplete="username" required autofocus><input type="password" name="password" placeholder="Mật khẩu" autocomplete="current-password" required><button class="pri">Đăng nhập</button><div class="small err" role="alert" style="color:#ff8a8a">' + esc(err) + '</div><div class="small">Quên mật khẩu: liên hệ nơi bán phần mềm để được cấp lại.</div></form>'
  const f = app.querySelector('form')
  f.onsubmit = async (e) => {
    e.preventDefault()
    const v = Object.fromEntries(new FormData(f)), say = (t) => { f.querySelector('.err').textContent = t }
    try {
      const r = await fetch('/api/company/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(v) }), j = await r.json()
      if (!r.ok) return say(j.error)
      pw = j.token; sessionStorage.setItem(PW_KEY, pw)
      if (j.must) companyPassword(true); else open_()
    } catch { say('Không kết nối được máy chủ.') }
  }
}
function companyPassword(first) {
  stopBooths()
  const app = document.getElementById('app')
  app.innerHTML = '<form class="login"><h2 style="margin:0">' + (first ? 'Đặt mật khẩu của bạn' : 'Đổi mật khẩu') + '</h2>' + (first ? '<div class="small">Mật khẩu đang dùng là mật khẩu tạm, hãy đổi trước khi vào.</div>' : '') + '<input type="password" name="old" placeholder="Mật khẩu hiện tại" autocomplete="current-password" required><input type="password" name="password" placeholder="Mật khẩu mới (ít nhất 10 ký tự)" autocomplete="new-password" minlength="10" required><input type="password" name="again" placeholder="Nhập lại mật khẩu mới" autocomplete="new-password" required><button class="pri">Lưu mật khẩu</button>' + (first ? '' : '<button type="button" data-back>Quay lại</button>') + '<div class="small err" role="alert" style="color:#ff8a8a"></div></form>'
  const f = app.querySelector('form')
  if (!first) f.querySelector('[data-back]').onclick = open_
  f.onsubmit = async (e) => {
    e.preventDefault()
    const v = Object.fromEntries(new FormData(f)), say = (t) => { f.querySelector('.err').textContent = t }
    if (v.password !== v.again) return say('Hai lần nhập không giống nhau.')
    try {
      const r = await fetch('/api/company/password', { method: 'POST', headers: { 'content-type': 'application/json', authorization: auth() }, body: JSON.stringify({ old: v.old, password: v.password }) }), j = await r.json()
      if (r.status === 401) return login(j.error)
      if (!r.ok) return say(j.error)
      pw = j.token; sessionStorage.setItem(PW_KEY, pw); open_()
    } catch { say('Không kết nối được máy chủ.') }
  }
}
async function loadMyCompany() {
  const { company: c, log, email, now } = await call('GET', '/api/company/me')
  const app = document.getElementById('app'), [cls, label] = orgState(c, now)
  app.innerHTML = ''
  app.append(...head('').childNodes)
  const main = $('<main><div class="cos"><section class="co"><div class="top"><b>' + esc(c.name) + '</b><span class="tag ' + cls + '">' + label + '</span><span class="grow"></span><span class="small">' + esc(email) + '</span><button data-pw>Đổi mật khẩu</button></div>' + orgNums(c) + '<div class="small">Gia hạn, thêm máy, thêm tài khoản booth hoặc thêm dung lượng: liên hệ nơi bán phần mềm.</div></section>'
    + '<section class="co"><div class="two"><div><h3>Tài khoản booth</h3>' + orgAccounts(c) + '</div><div><h3>Nhật ký</h3>' + orgLog(log) + '</div></div></section></div></main>').firstChild
  main.querySelector('[data-pw]').onclick = () => companyPassword(false)
  app.append(main)
}
`
