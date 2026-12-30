// Sổ show: lịch, tiền thu, tiền chi. Chỉ tính trên dữ liệu được đưa vào, không đụng tới file hay mạng.
// Bản dùng thử chạy nguyên hàm này trong trình duyệt nên nó phải tự đủ, không import gì.

/** data: { shows, costs, goal, crew } bị sửa tại chỗ; save() gọi sau mỗi lần sửa; newId() trả về mã mới; hashPw() băm mật khẩu. */
export function showBook({ data, now, newId, save, hashPw }) {
  const MONEY_MAX = 1e11
  const SHOWS_MAX = 20000
  const KEEP = 30 * 86400000
  data.shows ??= {}
  data.costs ??= {}
  data.goal ??= 0
  /** Tài khoản nhân sự: { tên đăng nhập: { name: tên trong lịch, pw, sessions } }. */
  data.crew ??= {}
  const fail = (error, status = 400) => [status, { error }]
  const line = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  const has = (o, id) => typeof id === 'string' && Object.hasOwn(o, id)
  const bad = (v) => v !== null && v !== undefined && v !== '' && !(Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= MONEY_MAX)
  /** Tiền là số đồng nguyên; để trống là chưa ghi, khác với 0 đồng. */
  const money = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v)))
  const isDay = (v) => {
    if (!/^20\d\d-\d\d-\d\d$/.test(v)) return false
    const d = new Date(v + 'T00:00:00Z')
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
  }
  const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
  const time = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '')
  const list = (v, max) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, max) : [])
  const live = (o) => Object.entries(o).filter(([, x]) => !x.gone).map(([id, x]) => ({ ...x, id }))
  function sweep() {
    for (const o of [data.shows, data.costs]) for (const [id, x] of Object.entries(o)) if (x.gone && now() - x.gone > KEEP) delete o[id]
  }
  /** Xoá chỉ đánh dấu, để bấm nhầm còn lấy lại được. */
  function mark(o, b) {
    const x = has(o, b.id) ? o[b.id] : null
    if (!x) return fail('Mục này không còn trong sổ. Hãy tải lại trang.', 404)
    if (b.action === 'remove') x.gone = now()
    else delete x.gone
    sweep()
    save()
    return [200, { ok: true }]
  }
  function cleanShow(b) {
    if (!isDay(b.date)) return 'Hãy chọn ngày của show.'
    const [title, type] = [line(b.title), line(b.type, 80)]
    if (!title && !type) return 'Hãy nhập tên show hoặc loại dịch vụ.'
    const staff = list(b.staff, 40).map((s) => ({ name: line(s.name, 60), pay: s.pay })).filter((s) => s.name)
    const costs = list(b.costs, 60).filter((c) => line(c.kind) || line(c.note) || money(c.amount))
    if ([b.price, b.paid, ...staff.map((s) => s.pay), ...costs.map((c) => c.amount)].some(bad)) return 'Số tiền không đúng.'
    return {
      date: b.date, start: time(b.start), end: time(b.end), title, type,
      status: ['giu', 'huy'].includes(b.status) ? b.status : 'chot',
      place: line(b.place, 300), customer: line(b.customer), contact: line(b.contact), brief: String(b.brief ?? '').trim().slice(0, 2000), note: String(b.note ?? '').trim().slice(0, 2000),
      price: money(b.price), paid: money(b.paid) ?? 0,
      staff: staff.map((s) => ({ name: s.name, pay: money(s.pay) })),
      costs: costs.map((c) => ({ kind: line(c.kind, 80) || 'Khác', amount: money(c.amount) ?? 0, note: line(c.note) }))
    }
  }
  const low = (v) => String(v ?? '').normalize('NFC').toLowerCase()
  /** Lịch của một người. Chỉ chép đúng các mục được xem: không có tiền, khách hàng hay ghi chú riêng. */
  function mine(name) {
    const from = new Date(now() - 60 * 86400000).toISOString().slice(0, 10)
    const shows = live(data.shows).filter((s) => s.status !== 'huy' && s.date >= from && s.staff.some((p) => low(p.name) === low(name)))
    return { owner: false, name, shows: shows.map((s) => ({ id: s.id, date: s.date, start: s.start, end: s.end, title: s.title, type: s.type, status: s.status, place: s.place, contact: s.contact, brief: s.brief ?? '', createdAt: s.createdAt, staff: s.staff.map((p) => ({ name: p.name })) })) }
  }
  const crewList = () => Object.entries(data.crew).map(([login, a]) => ({ login, name: a.name, lastLogin: a.lastLogin ?? 0 })).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  const full = (n) => Object.keys(data.shows).length + n > SHOWS_MAX
  return {
    'GET all': () => [200, { owner: true, shows: live(data.shows), costs: live(data.costs), goal: data.goal, crew: crewList() }],
    /** Chủ xem trước màn hình của một nhân sự. */
    'POST mine': (b) => [200, mine(line(b.name, 60))],
    'POST crew'(b) {
      const login = String(b.login ?? '').trim().toLowerCase()
      const old = has(data.crew, login) ? data.crew[login] : null
      if (b.action !== 'create' && !old) return fail('Không có tài khoản này.', 404)
      if (b.action === 'remove') {
        delete data.crew[login]
        save()
        return [200, { ok: true }]
      }
      if (!old && !/^[a-z0-9][a-z0-9._-]{2,39}$/.test(login)) return fail('Tên đăng nhập cần 3 đến 40 ký tự: chữ không dấu, số, dấu chấm hoặc gạch nối.')
      if (b.action === 'create' && (old || login === 'admin')) return fail('Tên đăng nhập này đã có, hãy chọn tên khác.', 409)
      const name = line(b.name, 60) || old?.name
      if (!name) return fail('Hãy chọn nhân sự.')
      const password = String(b.password ?? '')
      if ((!old || password) && (password.length < 8 || password.length > 100)) return fail('Mật khẩu cần ít nhất 8 ký tự.')
      // Đổi mật khẩu thì mọi máy đang đăng nhập phải vào lại.
      data.crew[login] = { ...(old ?? { createdAt: now() }), name, ...(password ? { pw: hashPw(password), sessions: [] } : {}) }
      save()
      return [200, { ok: true }]
    },
    /** Tạo (kèm `days` để lặp nhiều ngày liền), sửa, xoá, lấy lại. */
    'POST show'(b) {
      if (b.action === 'remove' || b.action === 'restore') return mark(data.shows, b)
      const x = cleanShow(b)
      if (typeof x === 'string') return fail(x)
      if (b.id) {
        const old = has(data.shows, b.id) ? data.shows[b.id] : null
        if (!old || old.gone) return fail('Show này vừa bị xoá ở nơi khác. Hãy tải lại trang.', 404)
        // Hai máy cùng mở một show: máy lưu sau không được đè mất phần máy kia vừa sửa.
        if (b.rev !== old.rev) return fail('Show này vừa được sửa ở máy khác. Hãy tải lại trang rồi sửa lại.', 409)
        data.shows[b.id] = { ...x, src: old.src, createdAt: old.createdAt, rev: old.rev + 1 }
        save()
        return [200, { ids: [b.id] }]
      }
      const days = Math.min(31, Math.max(1, Math.floor(Number(b.days)) || 1))
      if (full(days)) return fail('Sổ đã đầy.')
      const ids = Array.from({ length: days }, (_, i) => {
        const id = newId()
        // Tiền đã thu chỉ ghi vào ngày đầu, không nhân lên theo số ngày.
        data.shows[id] = { ...structuredClone(x), date: addDays(x.date, i), paid: i ? 0 : x.paid, createdAt: now(), rev: 1 }
        return id
      })
      save()
      return [200, { ids }]
    },
    /** Đánh dấu đã thu đủ nhiều show một lần. */
    'POST collect'(b) {
      const ids = (Array.isArray(b.ids) ? b.ids : []).filter((id) => has(data.shows, id) && !data.shows[id].gone && data.shows[id].price !== null)
      if (!ids.length) return fail('Không có show nào để ghi đã thu.')
      for (const id of ids) Object.assign(data.shows[id], { paid: data.shows[id].price, rev: data.shows[id].rev + 1 })
      save()
      return [200, { count: ids.length }]
    },
    /** Chi phí chung, không thuộc show nào: thuê studio, điện, thiết bị... */
    'POST cost'(b) {
      if (b.action === 'remove' || b.action === 'restore') return mark(data.costs, b)
      if (!isDay(b.date)) return fail('Hãy chọn ngày chi.')
      if (bad(b.amount) || !money(b.amount)) return fail('Hãy nhập số tiền.')
      if (b.id && (!has(data.costs, b.id) || data.costs[b.id].gone)) return fail('Khoản chi này không còn trong sổ. Hãy tải lại trang.', 404)
      const id = b.id || newId()
      data.costs[id] = { ...(data.costs[id] ?? { createdAt: now() }), date: b.date, kind: line(b.kind, 80) || 'Khác', amount: money(b.amount), note: line(b.note, 500) }
      save()
      return [200, { id }]
    },
    'POST goal'(b) {
      if (bad(b.goal)) return fail('Số tiền không đúng.')
      data.goal = money(b.goal) ?? 0
      save()
      return [200, { ok: true }]
    },
    /** Nhập từ Google Sheets. Dán lại cùng bảng thì dòng đã có được bỏ qua, kể cả dòng đã xoá trong sổ. */
    'POST import'(b) {
      const cost = b.what === 'chi'
      const rows = list(b.rows, 6000)
      if (!rows.length) return fail('Không có dòng nào để nhập.')
      const into = cost ? data.costs : data.shows
      const seen = new Set(Object.values(into).map((x) => x.src).filter(Boolean))
      const nth = new Map()
      const add = []
      let old = 0
      for (const r of rows) {
        const x = cost
          ? isDay(r.date) && !bad(r.amount) && money(r.amount) ? { date: r.date, kind: line(r.kind, 80) || 'Khác', amount: money(r.amount), note: line(r.note, 500) } : 'sai'
          : cleanShow(r)
        if (typeof x === 'string') return fail('Có dòng sai ngày hoặc số tiền, chưa nhập dòng nào.')
        const base = JSON.stringify(cost ? [x.date, x.kind, x.amount, x.note] : [x.date, x.type, x.price, x.title])
        // Hai dòng giống hệt nhau trong bảng là hai show khác nhau, nên đánh số lần xuất hiện.
        const n = (nth.get(base) ?? 0) + 1
        nth.set(base, n)
        const src = `${base}#${n}`
        if (seen.has(src)) old++
        else add.push(cost ? { ...x, src, createdAt: now() } : { ...x, src, createdAt: now(), rev: 1 })
      }
      if (!cost && full(add.length)) return fail('Sổ đã đầy.')
      for (const x of add) into[newId()] = x
      if (add.length) save()
      return [200, { added: add.length, old }]
    }
  }
}
