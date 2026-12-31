// Giao diện trang tải ảnh của khách. Mở được trong trình duyệt điện thoại lẫn trình duyệt bên trong Zalo.
import { inkOn } from './accent.mjs'

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const CSS = `*{box-sizing:border-box}
body{margin:0;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#111;color:#fff;-webkit-text-size-adjust:100%}
.wrap{max-width:560px;margin:0 auto;padding:28px 16px 40px;text-align:center}
h1{font-size:24px;line-height:1.25;margin:0 0 6px;overflow-wrap:anywhere;text-wrap:balance}
p{margin:0;color:#b8b8b8}
.btn{display:block;width:100%;min-height:52px;padding:13px 18px;border:0;border-radius:12px;font:inherit;font-weight:600;font-size:17px;text-decoration:none;cursor:pointer}
.main{background:var(--accent);color:var(--ink);margin:20px 0 8px}
.main:disabled{opacity:.6}
.plain{background:#2a2a2a;color:#fff;margin-top:10px}
[hidden]{display:none!important}
.btn:focus-visible{outline:3px solid #fff;outline-offset:2px}
figure{margin:28px 0 0}
figure img{display:block;width:auto;max-width:100%;max-height:80vh;margin:0 auto;border-radius:8px;background:#222}
.wide{max-width:1080px}
.grid{list-style:none;margin:24px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
.grid a{display:block;border-radius:8px;background:#222;color:#b8b8b8;text-decoration:none;overflow:hidden;font-size:14px;padding-bottom:6px}
/* Album: ảnh giữ nguyên tỉ lệ, xếp sát thành hàng cao bằng nhau nên không có khoảng trống. Bỏ lớp "rows" là về lưới ô đều như cũ. */
.grid.rows{display:flex;flex-wrap:wrap;gap:6px;--h:min((100vw - 40px)/3,190px)}.grid.rows.tall{--h:min((100vw - 40px)*.74,240px)}.grid.rows::after{content:"";flex:10000 1 0}
.grid.rows li{flex:var(--r) 1 calc(var(--r)*var(--h));min-width:0}.grid.rows a{border-radius:6px}.grid.rows img{aspect-ratio:var(--r)}
.grid.notime a{padding:0}.grid.notime img{margin:0}.grid.rows a{font-size:12px;white-space:nowrap}
.grid a:focus-visible{outline:3px solid #fff;outline-offset:2px}
.grid img{display:block;width:100%;aspect-ratio:3/4;object-fit:contain;background:#1a1a1a;margin-bottom:6px}
.two+.tip,.save .tip{margin-top:10px}.two{display:flex;gap:10px}.two .btn{margin-top:0}.grid li{position:relative}.picking label{position:absolute;inset:0;cursor:pointer;border-radius:8px}.picking input{position:absolute;opacity:0}.picking label span{position:absolute;top:8px;left:8px;width:30px;height:30px;border-radius:8px;border:2px solid #fff;background:rgba(0,0,0,.6)}
.picking input:checked~span{background:var(--accent)}.picking input:checked~span::after{content:"";position:absolute;left:9px;top:3px;width:7px;height:14px;border:solid var(--ink);border-width:0 3px 3px 0;transform:rotate(45deg)}.picking label:has(:checked){box-shadow:inset 0 0 0 4px var(--accent)}.picking label:has(:focus-visible){outline:3px solid #fff;outline-offset:2px}
.news{position:fixed;top:calc(12px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);z-index:3;min-height:48px;padding:10px 20px;border:0;border-radius:99px;background:#fff;color:#111;font:inherit;font-weight:600;cursor:pointer;box-shadow:0 4px 20px rgba(0,0,0,.5);white-space:nowrap}.news:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}body:has(#grid){overflow-anchor:none}
.bar{position:fixed;inset:auto 0 0;z-index:2;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:center;padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px));background:#222;border-top:1px solid #444}.bar p{flex:1 1 100%;text-align:center;color:#fff}.bar .btn{width:auto;margin:0;min-height:48px}.bar .btn:disabled{opacity:.45;cursor:default}.bar .red{color:#ff9d8f}.bar form,.bar .save{flex:1 1 100%;max-width:420px;margin:0 auto;text-align:left}.bar .save{text-align:center}.bar form .btn,.bar .save .btn{width:100%;margin:10px 0 0}.bar input{display:block;width:100%;min-height:48px;margin-top:6px;padding:10px 14px;border:1px solid #555;border-radius:10px;background:#1a1a1a;color:#fff;font:inherit}body:has(.bar) .wrap{padding-bottom:220px}
.pager{display:flex;gap:10px;align-items:center;justify-content:center;margin-top:24px}.pager .btn{width:auto;margin:0}
.all{max-width:420px;margin:16px auto 0}.all form{margin-top:14px;text-align:left}.all input{display:block;width:100%;min-height:48px;margin-top:6px;padding:10px 14px;border:1px solid #555;border-radius:10px;background:#1a1a1a;color:#fff;font:inherit}.all .main{margin:12px 0 0;text-align:center}.all #say{margin-top:12px}
.face{max-width:460px;margin:18px auto 0}.face>div{margin-top:14px;padding:16px;border-radius:12px;background:#1c1c1c;text-align:left}.face h2,.hits h2{font-size:18px;margin:0 0 8px}.face p{font-size:15px;margin-bottom:10px}.face label.ok{display:flex;gap:12px;align-items:flex-start;padding:6px 0 14px;color:#fff;cursor:pointer}.face label.ok input{flex:none;width:24px;height:24px;margin:0;accent-color:var(--accent)}.face #fsay{margin:14px 0 0;color:#fff}.face .btn[aria-disabled=true]{opacity:.45}.face .btn{text-align:center}
.hits{margin-top:24px}.hits section+section{margin-top:28px}.hits .grid{margin-top:14px}.hits li label{position:absolute;top:0;left:0;width:48px;height:48px;display:grid;place-items:center;cursor:pointer}.hits input{width:26px;height:26px;margin:0;accent-color:var(--accent)}.save{max-width:460px;margin:0 auto 24px}.hits .rest{margin:32px 0 -8px;padding-top:20px;border-top:1px solid #333}
.grid.events{grid-template-columns:repeat(auto-fill,minmax(min(220px,100%),1fr))}.grid.events a{padding:0 0 12px}.grid.events img,.grid.events .none{display:block;aspect-ratio:4/3;object-fit:cover;object-position:50% 25%;margin:0 0 10px;background:#1a1a1a}.grid.events b{display:block;padding:0 10px;color:#fff;font-size:17px;line-height:1.3;overflow-wrap:anywhere}
.pick{position:absolute;width:1px;height:1px;opacity:0}.pick:focus-visible+.btn{outline:3px solid #fff;outline-offset:2px}
.sent{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-top:16px}.sent img{width:96px;height:96px;object-fit:cover;border-radius:8px}
.kinds{margin:0 0 4px}.kinds .btn{padding:10px 8px;border:2px solid transparent}.kinds .btn[aria-pressed=true]{border-color:var(--accent);background:#1c1c1c}.kinds small{display:block;font-size:13px;font-weight:400;color:#b8b8b8}
.tip{font-size:14px}.wait{margin-top:28px}.foot{margin-top:36px;font-size:14px}
.dot{width:36px;height:36px;margin:28px auto 16px;border:3px solid #444;border-top-color:var(--accent);border-radius:50%;animation:r 1s linear infinite}
@keyframes r{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.dot{animation-duration:4s}}`

export const shell = (title, accent, body, script = '', wide = false) => `<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#111111">
<title>${esc(title)}</title><style>:root{--accent:${accent};--ink:${inkOn(accent)}}
${CSS}</style></head><body><div class="wrap${wide ? ' wide' : ''}">${body}</div>${script}</body></html>`

export const messagePage = (title, text, script = '') => shell(title, '#e8505b', `<h1>${esc(title)}</h1><p>${esc(text)}</p>`, script)

/** Album chưa có gì: chờ ảnh đầu tiên rồi mở lại trang. */
export const waitScript = (id, nonce) => `<script nonce="${nonce}">(${newsClient})(${JSON.stringify(id)})</script>`

function label(name) {
  if (name.startsWith('goc.')) return 'Tải ảnh gốc'
  if (name === 'ronbooth.jpg') return 'Tải ảnh in'
  if (name === 'ronbooth-boomerang.gif') return 'Tải Boomerang'
  if (name.endsWith('.gif')) return 'Tải ảnh động (GIF)'
  return `Tải ảnh ${/\d+/.exec(name)[0]}`
}

/** Album cả sự kiện: lưới ảnh nhỏ, bấm vào là mở trang tải ảnh của lượt đó. */
export function eventPage(e, nonce) {
  const time = (t) => {
    const d = new Date(t + 7 * 3600000).toISOString()
    return `${d.slice(11, 16)} ngày ${d.slice(8, 10)}/${d.slice(5, 7)}`
  }
  const short = (t) => time(t).replace(' ngày', '')
  const title = e.title || 'Album sự kiện'
  const grid = e.items.map((x) => `<li style="--r:${x.r}"><a href="/a/${x.id}"><img src="/a/${x.id}/${x.pic}" loading="lazy" alt="Ảnh chụp lúc ${time(x.at)}">${e.time ? short(x.at) : ''}</a></li>`).join('')
  // Cuộn gần tới cuối là trang tự tải thêm (newsClient). Nút này để bấm khi mạng yếu hoặc trình duyệt không chạy được mã.
  const pager = `<nav class="pager" id="rest" aria-label="Xem thêm"${e.items.length < e.total ? '' : ' hidden'}><a class="btn plain" id="more" href="/e/${e.id}?n=${e.items.length + e.step}">Xem thêm ảnh</a></nav>`
  const body = `<h1>${esc(title)}</h1>${
    e.total ? `<p><span id="total">${e.total} ${e.up ? 'ảnh' : 'lượt chụp'}</span>. Bấm vào ảnh để xem và lưu về máy.</p>${e.faces ? faceBox(`/e/${e.id}/faces`, 'album này', 'Cả album') : ''}${e.download ? all(e.up) : ''}<ul class="grid rows${e.up ? '' : ' tall'}${e.time ? '' : ' notime'}" id="grid" data-mark="${e.mark}" data-shown="${e.shown}" data-step="${e.step}"${e.up ? ' data-up' : ''}>${grid}</ul>${pager}` : '<p>Chưa có ảnh nào. Trang sẽ tự mở khi có ảnh, bạn cứ để nguyên trang này.</p>'
  }`
  return shell(title, e.accent, body, [e.download && allClient, e.faces && faceClient].filter(Boolean).map((f) => `<script nonce="${nonce}">{const d=(${device})();(${f})(${JSON.stringify(e.id)}, d, (${saveKit})(d))}</script>`).join('') + waitScript(e.id, nonce), true)
}

/**
 * Trang album đang mở tự thêm ảnh mới, chỉ đổi đúng các ô trong lưới: chỗ đang xem, ảnh đang chọn, ô mật khẩu và kết quả
 * tìm theo khuôn mặt giữ nguyên. Chạy trên máy của khách.
 */
function newsClient(id) {
  const grid = document.getElementById('grid')
  const started = Date.now()
  let mark = grid ? grid.dataset.mark : ''
  let total = grid ? parseInt(document.getElementById('total').textContent, 10) : 0
  const up = Boolean(grid) && 'up' in grid.dataset
  /** Dấu của phần đang hiện: máy chủ thấy còn khớp thì chỉ gửi phần thêm. */
  let shown = grid ? grid.dataset.shown : ''
  const step = grid ? Number(grid.dataset.step) : 0
  const idOf = (li) => li.querySelector('a').pathname.split('/').pop()
  const time = (t) => {
    const d = new Date(t + 7 * 3600000).toISOString()
    return d.slice(11, 16) + ' ngày ' + d.slice(8, 10) + '/' + d.slice(5, 7)
  }
  function tile(x) {
    const a = document.createElement('a')
    a.href = '/a/' + x.id
    const img = document.createElement('img')
    img.loading = 'lazy'
    img.src = '/a/' + x.id + '/' + x.pic
    img.alt = 'Ảnh chụp lúc ' + time(x.at)
    a.append(img, grid.classList.contains('notime') ? '' : time(x.at).replace(' ngày', ''))
    const li = document.createElement('li')
    li.style.setProperty('--r', x.r)
    li.append(a)
    return li
  }

  // ---- Nút báo có ảnh mới, khi ảnh nằm ngoài màn hình hoặc chưa tải tới ----
  const pill = document.createElement('button')
  pill.className = 'news'
  pill.hidden = true
  const live = document.createElement('p')
  live.className = 'sr'
  live.setAttribute('role', 'status')
  document.body.append(pill, live)
  const fresh = new Set()
  /** Ảnh mới nằm ở cuối album mà khách chưa cuộn tới. */
  let away = 0
  function tell() {
    const n = fresh.size + away
    pill.hidden = !n
    pill.textContent = 'Có ' + n + (up ? ' ảnh mới' : ' lượt chụp mới')
  }
  const seen = 'IntersectionObserver' in window ? new IntersectionObserver((list) => {
    for (const x of list) if (x.isIntersecting) {
      seen.unobserve(x.target)
      fresh.delete(x.target)
    }
    tell()
  }, { threshold: 0.5 }) : null
  const go = (li) => li && li.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' })
  pill.onclick = async () => {
    const li = [...fresh].find((x) => x.isConnected)
    if (li) return go(li)
    const n = away
    if (await ask(Infinity)) go(grid.children[Math.max(0, grid.children.length - n)])
  }

  /** j: { from, items, total, v, shown }. from > 0 là chỉ thêm vào cuối; `news` là lần hỏi ảnh mới, không phải cuộn xem thêm. */
  function merge(j, news) {
    const old = new Map([...grid.children].map((li) => [idOf(li), li]))
    const more = j.total - total
    // Khách đang xem phía dưới: giữ yên ảnh đang nhìn, dù phía trên có thêm ảnh.
    const anchor = grid.getBoundingClientRect().top < 0 ? [...grid.children].find((li) => li.getBoundingClientRect().bottom > 0) : null
    const top = anchor ? anchor.getBoundingClientRect().top : 0
    const added = []
    if (j.from) grid.append(...j.items.filter((x) => !old.has(x.id)).map((x) => {
      added.push(tile(x))
      return added.at(-1)
    }))
    else {
      const want = new Set(j.items.map((x) => x.id))
      for (const [k, li] of old) if (!want.has(k)) {
        fresh.delete(li)
        li.remove()
      }
      j.items.forEach((x, i) => {
        let li = old.get(x.id)
        if (!li) {
          li = tile(x)
          added.push(li)
        }
        if (grid.children[i] !== li) grid.insertBefore(li, grid.children[i] || null)
      })
      if (anchor && anchor.isConnected) scrollBy(0, anchor.getBoundingClientRect().top - top)
    }
    document.getElementById('total').textContent = j.total + (up ? ' ảnh' : ' lượt chụp')
    if (added.length) {
      for (const li of added) if (seen && news) {
        fresh.add(li)
        seen.observe(li)
      }
      document.dispatchEvent(new Event('anh-moi'))
    }
    away = Math.min(j.total - grid.children.length, Math.max(0, away + (news ? more - added.length : 0)))
    if (more > 0) live.textContent = 'Có thêm ' + more + (up ? ' ảnh mới.' : ' lượt chụp mới.')
    // Đợi trình duyệt xem ảnh mới có nằm trong màn hình không rồi mới hiện nút.
    if (seen) setTimeout(tell, 300)
    else tell()
    mark = j.v
    total = j.total
    shown = j.shown
    $rest.hidden = grid.children.length >= total
    // Mở xem một ảnh rồi quay lại thì trang có đủ chừng này ảnh, nên về đúng chỗ đang xem.
    if (grid.children.length > step) history.replaceState(history.state, '', '/e/' + id + '?n=' + grid.children.length + location.hash)
    watch()
  }

  // ---- Hỏi máy chủ: ảnh mới, và phần tiếp theo khi cuộn gần tới cuối. Lần lượt từng việc một. ----
  const $rest = document.getElementById('rest')
  const $more = document.getElementById('more')
  let line = Promise.resolve()
  /** more: cần thêm mấy ảnh ở cuối, Infinity là tất cả. Trả về false khi mất mạng. */
  const ask = (more) => (line = line.then(() => load(more)))
  async function load(want) {
    const n = grid ? grid.children.length : 0
    const more = Math.min(want, Math.max(0, total - n))
    if (want && !more) return true
    if (more) $more.textContent = 'Đang tải thêm…'
    try {
      const r = await fetch('/e/' + id + '/moi?n=' + n + '&t=' + total + '&v=' + mark + '&s=' + shown + (more ? '&more=' + more : ''), { cache: 'no-store' })
      if (r.status === 410) return location.reload()
      if (more && r.status !== 200) throw new Error()
      if (r.status === 200) {
        const j = await r.json()
        // Ảnh đầu tiên, hoặc album vừa hết ảnh: mở lại trang để có đủ các nút.
        if (grid ? !j.total : j.total) return location.reload()
        if (grid) merge(j, !more)
        else mark = j.v
      } else if (grid) watch()
      if (more) $more.textContent = 'Xem thêm ảnh'
      return true
    } catch (e) {
      // Mất mạng: lần hỏi sau, hoặc khách bấm nút, thì tải tiếp.
      if (more) $more.textContent = 'Mạng yếu, bấm để tải tiếp'
      return false
    }
  }
  const near = grid && 'IntersectionObserver' in window ? new IntersectionObserver((list) => list.some((x) => x.isIntersecting) && ask(step), { rootMargin: '1500px 0px' }) : null
  /** Theo dõi lại từ đầu, để nút vẫn còn gần màn hình thì tải tiếp luôn. */
  function watch() {
    if (!near) return
    near.disconnect()
    if (!$rest.hidden) near.observe($rest)
  }
  if (grid) {
    // Nút "Chọn tất cả" cần đủ ảnh.
    grid.all = () => ask(Infinity)
    $more.onclick = (e) => {
      e.preventDefault()
      ask(step)
    }
    watch()
  }

  let timer = 0
  async function check() {
    clearTimeout(timer)
    if (document.hidden) return
    await ask(0)
    clearTimeout(timer)
    // Hỏi dày lúc đầu, thưa dần khi để trang mở lâu.
    const open = Date.now() - started
    timer = setTimeout(check, (open < 900000 ? 10000 : open < 7200000 ? 30000 : 120000) * (0.85 + Math.random() * 0.3))
  }
  document.addEventListener('visibilitychange', check)
  timer = setTimeout(check, 10000)
}

/** Tìm ảnh theo khuôn mặt. Phải đồng ý thì mới chọn được ảnh; báo rõ đây là dữ liệu nhạy cảm. */
const faceBox = (url, where, rest) => `<div class="face"><button class="btn main" id="fask" aria-expanded="false" aria-controls="fbox">Tìm ảnh có mặt bạn</button>
<div id="fbox" data-url="${url}" data-rest="${rest}" hidden><p>Bạn gửi một ảnh selfie, trang sẽ tìm các ảnh có mặt bạn trong ${where}.</p>
<p>Khuôn mặt là dữ liệu cá nhân nhạy cảm. Selfie chỉ dùng để tìm lần này, ngay trên máy chủ của đơn vị chụp ảnh, không lưu lại và không gửi cho bên khác. Bạn có thể không dùng tính năng này mà vẫn xem được mọi ảnh.</p>
<label class="ok"><input type="checkbox" id="fok"><span>Tôi đồng ý cho quét khuôn mặt trong ảnh tôi gửi để tìm ảnh của tôi. Nếu là ảnh trẻ em, tôi là cha mẹ hoặc người giám hộ.</span></label>
<input class="pick" type="file" id="fcam" accept="image/*" capture="user" disabled><label class="btn main" for="fcam" aria-disabled="true">Chụp selfie</label>
<input class="pick" type="file" id="ffile" accept="image/*" disabled><label class="btn plain" for="ffile" aria-disabled="true">Chọn ảnh có sẵn</label>
<p id="fsay" role="status"></p></div></div><div class="hits" id="hits"></div>`

/** Link chung của một khách hàng: các sự kiện của họ, và tìm khuôn mặt một lần trong mọi sự kiện đang bật. */
export function customerPage(c, nonce) {
  const day = (t) => new Date(t + 7 * 3600000).toISOString().slice(0, 10).split('-').reverse().join('/')
  const list = c.events.map((e) => `<li><a href="/e/${e.id}">${e.cover ? `<img src="/a/${e.cover.id}/${e.cover.pic}" loading="lazy" alt="">` : '<span class="none"></span>'}<b>${esc(e.title || 'Album sự kiện')}</b>${e.count ? `${e.count} ảnh · ${day(e.first)}` : 'Chưa có ảnh'}</a></li>`).join('')
  const body = `<h1>${esc(c.name)}</h1><p>${c.events.length} sự kiện. Bấm vào sự kiện để xem và lưu ảnh.</p>${c.faces ? faceBox(`/k/${c.id}/faces`, c.faces < c.events.length ? `${c.faces} trong ${c.events.length} sự kiện có bật tìm khuôn mặt` : 'tất cả sự kiện ở trang này', 'Các sự kiện') : ''}<ul class="grid events">${list}</ul>`
  return shell(c.name, c.accent, body, c.faces ? `<script nonce="${nonce}">{const d=(${device})();(${faceClient})('', d, (${saveKit})(d))}</script>` : '', true)
}

/** Lưu nhiều ảnh về máy của khách, từng ảnh chứ không nén zip. Chạy trên máy của khách. */
function saveKit({ ios, canShare }) {
  /**
   * iPhone nhận ảnh qua bảng chia sẻ, phải tải sẵn vào bộ nhớ nên chia đợt. Máy yếu bị đầy bộ nhớ thì trình duyệt tự mở lại
   * trang: dấu `luu-dot` còn sót lại cho biết điều đó, lần sau đợt nhỏ đi một nửa.
   */
  const PART_FILES = 20
  /** Bản nhẹ mỗi ảnh chưa tới 1 MB nên một đợt chứa được nhiều ảnh hơn. */
  const LIGHT_FILES = 120
  const PART_MIN = 60e6
  const save = (box, name, value) => {
    try {
      if (value === undefined) return box().getItem(name) || ''
      if (value === '') box().removeItem(name)
      else box().setItem(name, value)
    } catch (e) {
      /* trình duyệt chặn lưu */
    }
    return ''
  }
  const tab = () => sessionStorage
  const own = () => localStorage
  let partBytes = Math.max(PART_MIN, Number(save(own, 'luu-co')) || 200e6)
  if (save(tab, 'luu-dot')) {
    partBytes = Math.max(PART_MIN, partBytes / 2)
    save(own, 'luu-co', String(partBytes))
    save(tab, 'luu-dot', '')
  }
  // Khách tự tải lại hoặc rời trang thì không tính.
  if (ios) addEventListener('pagehide', () => save(tab, 'luu-dot', ''))
  /** Đổi lựa chọn hoặc tìm lại thì tăng, để việc chuẩn bị ảnh còn dở của lần trước tự dừng. */
  let turn = 0
  async function fetchFile(x) {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(x.url)
        if (!r.ok) throw new Error('http')
        const b = await r.blob()
        return new File([b], x.name, { type: b.type })
      } catch (e) {
        if (i >= 2) throw e
        await new Promise((done) => setTimeout(done, 1500))
      }
    }
  }
  const mb = (list) => {
    const n = list.reduce((s, x) => s + x.size, 0)
    return n >= 1e9 ? (n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB'
  }
  /** Giữ màn hình sáng trong lúc tải, vì tắt màn hình là điện thoại dừng tải. */
  let lamp = null
  async function awake(on) {
    try {
      if (on && !lamp) lamp = await navigator.wakeLock.request('screen')
      else if (!on && lamp) {
        lamp.release()
        lamp = null
      }
    } catch (e) {
      /* trình duyệt không có */
    }
  }
  /**
   * items: [{ id, at, files, on }], `hint` là câu hướng dẫn lúc chưa bấm. Có `memo` (mã album) là lưu cả album: nhớ ảnh nào đã
   * lưu, để dừng giữa chừng rồi mở lại thì làm tiếp phần còn lại.
   */
  function saver(items, hint, memo) {
    let done = new Set()
    try {
      if (memo) done = new Set(JSON.parse(save(own, 'luu-' + memo) || '[]'))
    } catch (e) {
      /* dữ liệu cũ hỏng: coi như chưa lưu ảnh nào */
    }
    const saved = (list) => {
      if (!memo) return
      list.forEach((x) => done.add(x.key))
      save(own, 'luu-' + memo, JSON.stringify([...done]))
    }
    const box = document.createElement('div')
    box.className = 'save'
    const go = document.createElement('button')
    go.className = 'btn main'
    const tip = document.createElement('p')
    tip.className = 'tip'
    tip.setAttribute('role', 'status')
    const redo = document.createElement('button')
    redo.className = 'btn plain'
    redo.textContent = 'Lưu lại từ đầu'
    redo.hidden = true
    redo.onclick = () => {
      every().forEach((x) => done.delete(x.key))
      save(own, 'luu-' + memo, JSON.stringify([...done]))
      reset()
    }
    /** iPhone: chọn ảnh gốc hay bản nhẹ. Bản nhẹ ít đợt hơn nhiều. */
    let light = false
    const kinds = document.createElement('div')
    kinds.className = 'two kinds'
    kinds.setAttribute('role', 'group')
    kinds.setAttribute('aria-label', 'Cỡ ảnh')
    const twin = ios && canShare && items.some((x) => x.view)
    const kind = [false, true].map((value) => {
      const b = document.createElement('button')
      b.className = 'btn plain'
      b.onclick = () => {
        light = value
        reset()
      }
      if (twin) kinds.append(b)
      return b
    })
    kinds.hidden = !twin
    box.append(kinds, go, tip, redo)
    const every = (small = light) => items.filter((x) => x.on).flatMap((x) => (small && x.view ? [{ name: 'xem.jpg', size: x.view }] : x.files).map((f, i) => ({ key: x.id.slice(0, 10) + f.name, url: '/a/' + x.id + '/' + f.name, size: f.size, name: 'anh-' + new Date(x.at + 7 * 3600000).toISOString().slice(0, 19).replace(/\D/g, '') + '-' + x.id.slice(0, 4) + '-' + (f.name === 'xem.jpg' ? '2048' : i + 1) + (f.name.endsWith('.png') ? '.png' : '.jpg') })))
    function reset() {
      const mine = ++turn
      awake(false)
      save(tab, 'luu-dot', '')
      const all = every()
      const list = all.filter((x) => !done.has(x.key))
      const before = all.length - list.length
      redo.hidden = !before
      go.hidden = false
      go.disabled = !list.length
      go.textContent = list.length ? 'Lưu ' + (before ? 'tiếp ' : '') + list.length + ' ảnh ' + (ios ? 'vào ứng dụng Ảnh' : 'về máy') + (memo && !twin ? ' (' + mb(list) + ')' : '') : all.length ? 'Đã lưu đủ ' + all.length + ' ảnh' : 'Chưa chọn ảnh nào'
      if (ios && !canShare) {
        go.hidden = true
        tip.textContent = 'Muốn lưu hết một lần, hãy mở link album này bằng Safari (iOS 17 trở lên). Ở đây, bạn bấm vào từng ảnh rồi nhấn giữ để lưu.'
        return
      }
      const parts = ios ? split(list) : []
      kinds.hidden = !twin || !all.length
      kind.forEach((b, i) => {
        const some = every(i === 1)
        const n = split(some, i === 1).length
        b.textContent = i ? 'Ảnh nhẹ 2048px' : 'Ảnh gốc'
        b.append(Object.assign(document.createElement('small'), { textContent: mb(some) + (n > 1 ? ', ' + n + ' đợt' : '') }))
        b.setAttribute('aria-pressed', String(light === (i === 1)))
      })
      tip.textContent = (before ? 'Máy này đã lưu ' + before + ' ảnh. ' : '') + (list.length ? (light ? 'Ảnh nhẹ, cạnh dài 2048px, đủ đẹp để xem và đăng mạng. Muốn in lớn thì chọn Ảnh gốc.' : hint) + (parts.length > 1 ? ' iPhone chỉ nhận từng đợt nên sẽ có ' + parts.length + ' đợt, mỗi đợt bấm lưu một lần. Hãy để màn hình mở.' : '') : '')
      go.onclick = () => {
        redo.hidden = true
        kinds.hidden = true
        awake(true)
        return ios ? prepare(parts, 0, mine) : download(list, mine)
      }
    }
    /** Máy từng bị đầy bộ nhớ, hoặc không nhận nhiều ảnh một lúc, thì đợt nhẹ cũng nhỏ đi. */
    const most = (small) => Math.max(PART_FILES, small ? Math.round(LIGHT_FILES * partBytes / 200e6) : 0)
    function split(list, small = light) {
      const max = most(small)
      const parts = []
      let bytes = 0
      for (const x of list) {
        const last = parts[parts.length - 1]
        if (last && last.length < max && bytes + x.size <= partBytes) {
          last.push(x)
          bytes += x.size
        } else {
          parts.push([x])
          bytes = x.size
        }
      }
      return parts
    }
    /** iPhone: tải sẵn một phần, rồi chờ khách bấm, vì bảng chia sẻ chỉ mở được ngay trong lúc bấm. */
    async function prepare(parts, n, mine) {
      const files = []
      const list = parts[n]
      const part = parts.length > 1 ? ' (đợt ' + (n + 1) + '/' + parts.length + ')' : ''
      let [next, got] = [0, 0]
      const show = () => (go.textContent = 'Đang tải ảnh ' + Math.min(got + 1, list.length) + '/' + list.length + part + '…')
      go.disabled = true
      show()
      save(tab, 'luu-dot', '1')
      /** Tải ba ảnh cùng lúc cho nhanh; hỏng một ảnh thì dừng cả đợt. */
      async function lane() {
        while (next < list.length && mine === turn) {
          const i = next++
          try {
            files[i] = await fetchFile(list[i])
          } catch (e) {
            next = list.length
            throw e
          }
          got++
          if (mine === turn) show()
        }
      }
      try {
        await Promise.all([lane(), lane(), lane()])
        if (mine !== turn) return
      } catch (e) {
        if (mine !== turn) return
        save(tab, 'luu-dot', '')
        go.disabled = false
        go.textContent = 'Thử lại' + part
        go.onclick = () => prepare(parts, n, mine)
        tip.textContent = 'Mạng yếu, chưa tải đủ ảnh.'
        return
      }
      go.disabled = false
      go.textContent = 'Bấm để lưu ' + files.length + ' ảnh' + part
      tip.textContent = 'Bấm nút, rồi chọn Lưu ' + (files.length > 1 ? files.length + ' hình ảnh' : 'hình ảnh') + '. ' + (light ? 'Ảnh nhẹ' : 'Ảnh gốc') + ' sẽ vào ứng dụng Ảnh.'
      go.onclick = () => {
        navigator.share({ files }).then(() => {
          saved(list)
          if (mine !== turn) return
          if (n + 1 < parts.length) return prepare(parts, n + 1, mine)
          reset()
          tip.textContent = 'Xong. Hãy mở ứng dụng Ảnh để xem.'
        }).catch((e) => {
          if (mine !== turn || (e && e.name === 'AbortError')) return
          if (list.length > PART_FILES && partBytes > PART_MIN) {
            partBytes = Math.max(PART_MIN, partBytes / 2)
            save(own, 'luu-co', String(partBytes))
            reset()
            tip.textContent = 'iPhone chưa nhận nhiều ảnh như vậy một lúc. Mình đã chia nhỏ hơn, hãy bấm lại.'
          } else tip.textContent = 'Chưa mở được bảng lưu ảnh, hãy bấm lại.'
        })
      }
    }
    async function download(list, mine) {
      go.disabled = true
      tip.textContent = 'Nếu trình duyệt hỏi, hãy cho phép tải nhiều file.'
      // Nhiều ảnh: tải xong ảnh này mới tới ảnh kia, để điện thoại không phải tải hàng trăm ảnh cùng lúc.
      const slow = list.length > 20
      for (let i = 0; i < list.length; i++) {
        go.textContent = 'Đang tải ' + (i + 1) + '/' + list.length + '…'
        const a = document.createElement('a')
        a.href = list[i].url + '?dl=1'
        a.download = list[i].name
        if (slow) {
          try {
            const url = URL.createObjectURL(await fetchFile(list[i]))
            a.href = url
            setTimeout(() => URL.revokeObjectURL(url), 60000)
          } catch (e) {
            if (mine !== turn) return
            awake(false)
            go.disabled = false
            go.textContent = 'Tải tiếp ' + (list.length - i) + ' ảnh'
            go.onclick = () => {
              awake(true)
              download(list.slice(i), mine)
            }
            tip.textContent = 'Mạng yếu, đã tải được ' + i + ' ảnh.'
            return
          }
          if (mine !== turn) return
        }
        document.body.append(a)
        a.click()
        a.remove()
        saved([list[i]])
        await new Promise((r) => setTimeout(r, slow ? 200 : 700))
        if (mine !== turn) return
      }
      reset()
      tip.textContent = 'Đã gửi ' + list.length + ' ảnh vào mục Tải về, ảnh lớn có thể cần thêm ít phút. Nếu đang xem trong Zalo mà không tải được, hãy mở link này bằng Chrome.'
    }
    reset()
    return { box, reset }
  }
  return { saver, cancel: () => turn++ }
}

/** Chạy trên máy của khách. */
function faceClient(id, _device, { saver, cancel }) {
  const $ = (s) => document.getElementById(s)
  const inputs = [$('fcam'), $('ffile')]
  const show = (open) => {
    $('fbox').hidden = !open
    $('fask').setAttribute('aria-expanded', String(open))
  }
  const allow = (on) => {
    for (const i of inputs) {
      i.disabled = !on
      document.querySelector('label[for=' + i.id + ']').setAttribute('aria-disabled', String(!on))
    }
  }
  $('fask').onclick = () => show($('fbox').hidden)
  // Quay lại trang bằng nút Back: trình duyệt có thể tự đánh dấu lại ô đồng ý, nên luôn bắt đầu từ chưa đồng ý.
  addEventListener('pageshow', () => {
    $('fok').checked = false
    allow(false)
  })
  $('fok').onchange = () => allow($('fok').checked)
  if (location.hash === '#mat') show(true)
  /** Thu nhỏ và xoay đúng chiều ngay trên máy khách, nên thông tin kèm theo ảnh (vị trí, giờ chụp) cũng không gửi đi. */
  async function shrink(file) {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode().catch(() => {
        throw new Error('Không đọc được ảnh này, hãy chọn ảnh khác.')
      })
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.naturalWidth * k))
      c.height = Math.max(1, Math.round(img.naturalHeight * k))
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      return await new Promise((done) => c.toBlob(done, 'image/jpeg', 0.9))
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  const time = (t) => {
    const d = new Date(t + 7 * 3600000).toISOString()
    return d.slice(11, 16) + ' ngày ' + d.slice(8, 10) + '/' + d.slice(5, 7)
  }
  function group(title, items, changed) {
    if (!items.length) return []
    const box = document.createElement('section')
    const h2 = document.createElement('h2')
    h2.textContent = title + ' (' + items.length + ')'
    const ul = document.createElement('ul')
    const clock = !document.querySelector('#grid.notime')
    ul.className = clock ? 'grid' : 'grid notime'
    for (const x of items) {
      const a = document.createElement('a')
      a.href = '/a/' + x.id
      const img = document.createElement('img')
      img.src = '/a/' + x.id + '/' + x.pic
      img.loading = 'lazy'
      img.alt = 'Ảnh chụp lúc ' + time(x.at)
      // Tìm trong nhiều sự kiện thì ghi tên sự kiện dưới ảnh.
      a.append(img, x.event || (clock ? time(x.at) : ''))
      const li = document.createElement('li')
      const tick = document.createElement('label')
      const check = Object.assign(document.createElement('input'), { type: 'checkbox', checked: x.on, onchange: () => {
        x.on = check.checked
        changed()
      } })
      check.setAttribute('aria-label', 'Chọn để lưu: ' + img.alt)
      tick.append(check)
      li.append(a, tick)
      ul.append(li)
    }
    box.append(h2, ul)
    return [box]
  }
  async function find(input) {
    const file = input.files[0]
    input.value = ''
    if (!file || !$('fok').checked) return
    allow(false)
    cancel()
    $('hits').replaceChildren()
    $('fsay').textContent = 'Đang tìm…'
    try {
      const r = await fetch($('fbox').dataset.url + '?dong-y=1', { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: await shrink(file) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      const sure = j.items.filter((x) => x.sure)
      const maybe = j.items.filter((x) => !x.sure)
      const wait = j.left ? ' Còn ' + j.left + ' ảnh đang được quét, hãy tìm lại sau ít phút.' : ''
      $('fsay').textContent = (j.items.length ? 'Đã tìm xong, xem ảnh bên dưới. Hãy thử ảnh khác nếu thấy thiếu.' : 'Chưa thấy ảnh nào có mặt bạn. Hãy thử một ảnh rõ mặt hơn, nhìn thẳng và đủ sáng.') + wait
      // Nhóm "Có thể là bạn" hay có người khác: để khách tự chọn.
      j.items.forEach((x) => (x.on = x.sure))
      const save = j.items.length ? saver(j.items, 'Đánh dấu hoặc bỏ dấu ở góc ảnh để chọn ảnh cần lưu.') : null
      $('hits').append(...(save ? [save.box] : []), ...group('Ảnh có mặt bạn', sure, () => save.reset()), ...group('Có thể là bạn', maybe, () => save.reset()))
      if (j.items.length) {
        const rest = document.createElement('h2')
        rest.className = 'rest'
        rest.textContent = $('fbox').dataset.rest
        $('hits').append(rest)
      }
      if (j.items.length) $('hits').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' })
    } catch (e) {
      $('fsay').textContent = e instanceof TypeError || e instanceof SyntaxError ? 'Mạng yếu, hãy thử lại.' : e.message
    }
    allow($('fok').checked)
  }
  for (const i of inputs) i.onchange = () => find(i)
}

/** Tải tất cả, hoặc chọn vài ảnh để tải và (ở album tự tạo) xoá. Tải và xoá đều cần mật khẩu của người tổ chức. */
const all = (up) => `<div class="all" id="all"${up ? ' data-up' : ''}><div class="two"><button class="btn plain" id="pick">Chọn ảnh</button><button class="btn plain" id="ask">Tải tất cả ảnh</button></div>
<p class="tip">${up ? 'Bấm Chọn ảnh để tải hoặc xoá vài ảnh.' : 'Bấm Chọn ảnh để tải vài lượt chụp.'}</p>
<form id="box" hidden><label for="pw">Mật khẩu do người tổ chức cung cấp</label><input id="pw" type="password" autocomplete="off" autocapitalize="none" maxlength="100" required>
<button class="btn main" id="ok">Tiếp tục</button></form><p id="say" role="status"></p><div id="parts"></div></div>`

/** Chạy trên máy của khách. */
function allClient(id, { ios, phone, canShare }, { saver, cancel }) {
  /** Điện thoại lưu thẳng từng ảnh gốc được, không cần file zip. Trình duyệt trong Zalo, Facebook trên Android thì không chắc. */
  const inApp = /Zalo|FBAN|FBAV|; wv\)/.test(navigator.userAgent)
  const direct = phone && (ios ? canShare : !inApp)
  const HINT = ios ? 'Ảnh gốc, giữ nguyên chất lượng.' : 'Ảnh gốc, giữ nguyên chất lượng, tải thẳng về máy và hiện trong thư viện ảnh.'
  const $ = (s) => document.getElementById(s)
  const size = (b) => (b >= 1e9 ? (b / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB')
  const up = 'up' in $('all').dataset
  const unit = up ? ' ảnh' : ' lượt chụp'
  /** Giữ trong thẻ này: chìa khoá tạm và các ảnh đang chọn, để mở ảnh rồi quay lại không phải làm lại. */
  const store = (name, value) => {
    try {
      if (value === undefined) return sessionStorage.getItem(name + id) || ''
      if (value) sessionStorage.setItem(name + id, value)
      else sessionStorage.removeItem(name + id)
    } catch (e) {
      /* trình duyệt chặn lưu */
    }
    return ''
  }
  let key = store('album-')
  const keep = (k) => {
    key = k
    store('album-', k)
  }
  async function post(path, body) {
    const r = await fetch('/e/' + id + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json()
    if (!r.ok) throw Object.assign(new Error(j.error), { again: j.again })
    return j
  }
  const button = (text, name, onclick, off) => Object.assign(document.createElement('button'), { className: 'btn ' + name, textContent: text, onclick, disabled: Boolean(off) })

  // ---- Thanh chọn ảnh ở dưới cùng. Đang mở thì mọi lời báo và ô mật khẩu nằm trong đó. ----
  const grid = $('grid')
  const text = document.createElement('p')
  text.setAttribute('role', 'status')
  let bar = null
  let picked = new Set()
  const say = (t) => ((bar ? text : $('say')).textContent = t)
  const box = $('box')
  /** Việc đang chờ mật khẩu. */
  let next = null
  function askPassword() {
    if (bar) bar.replaceChildren(text, box, button('Quay lại', 'plain', draw))
    else $('all').insertBefore(box, $('say'))
    say('')
    box.hidden = false
    $('pw').value = ''
    $('pw').focus()
  }
  const closePassword = () => {
    box.hidden = true
    $('all').insertBefore(box, $('say'))
  }
  function fail(e) {
    if (e.again) {
      keep('')
      askPassword()
    } else if (bar) draw()
    say(e instanceof TypeError || e instanceof SyntaxError ? 'Mạng yếu, hãy thử lại.' : e.message)
  }
  function withKey(job) {
    next = job
    if (key) job().catch(fail)
    else askPassword()
  }
  box.onsubmit = async (ev) => {
    ev.preventDefault()
    $('ok').disabled = true
    say('Đang kiểm tra…')
    const job = next
    try {
      keep((await post('/key', { password: $('pw').value })).key)
      // Trong lúc chờ, khách có thể đã bấm Quay lại.
      if (!box.hidden) {
        closePassword()
        say('')
        job().catch(fail)
      }
    } catch (e) {
      say(e instanceof TypeError || e instanceof SyntaxError ? 'Mạng yếu, hãy thử lại.' : e.message)
    }
    $('ok').disabled = false
  }

  // ---- Tải file zip ----
  const HOW = phone ? 'Tải xong, mở file zip trong ứng dụng Tệp hoặc mục Tải về để giải nén. Nếu đang xem trong Zalo mà không tải được, hãy mở link này bằng Safari hoặc Chrome.' : 'File zip cần giải nén sau khi tải.'
  const about = (parts) => (parts.length > 1 ? 'Ảnh được chia thành ' + parts.length + ' phần, bấm tải từng phần. Phần nào lỗi thì chỉ cần tải lại phần đó. ' : '') + HOW
  const links = (parts, pick) => parts.map((p, i) => {
    const a = document.createElement('a')
    a.className = 'btn main'
    a.href = '/e/' + id + '/zip?p=' + (i + 1) + (phone ? '&m=1' : '') + (pick ? '&c=' + pick : '') + '&k=' + encodeURIComponent(key)
    a.textContent = (parts.length > 1 ? 'Tải phần ' + (i + 1) : 'Tải về') + ' (' + p.shots + unit + ', ' + size(p.size) + ')'
    return a
  })
  async function everything() {
    say('Đang chuẩn bị…')
    const { parts, items } = await post('/key', { key, small: phone, items: direct })
    if (!parts.length) return say('Album không còn ảnh nào.')
    const zips = () => {
      cancel()
      say(about(parts))
      $('parts').replaceChildren(...links(parts))
    }
    const list = direct ? items.filter((x) => x.files.length) : []
    if (!list.length) return zips()
    say('')
    list.forEach((x) => (x.on = true))
    $('parts').replaceChildren(saver(list, HINT + ' Nên dùng Wi-Fi.', id).box, button('Tải file zip', 'plain', zips))
  }
  $('ask').onclick = () => {
    stop()
    cancel()
    const open = !box.hidden
    closePassword()
    $('parts').replaceChildren()
    say('')
    if (!open) withKey(everything)
  }

  // ---- Chọn vài ảnh ----
  const boxes = () => [...grid.querySelectorAll('input')]
  function mark() {
    boxes().forEach((x) => (x.checked = picked.has(x.value)))
    store('chon-', JSON.stringify([...picked]))
    draw()
  }
  function stop() {
    if (!bar) return
    cancel()
    closePassword()
    bar.remove()
    bar = null
    picked = new Set()
    store('chon-', '')
    grid.classList.remove('picking')
    grid.querySelectorAll('label').forEach((x) => x.remove())
    $('pick').textContent = 'Chọn ảnh'
  }
  function draw() {
    cancel()
    closePassword()
    const n = picked.size
    const page = boxes()
    const away = n - page.filter((x) => x.checked).length
    text.textContent = n ? 'Đã chọn ' + n + unit + (away ? ', trong đó ' + away + ' chưa hiện ra' : '') : 'Bấm vào ảnh để chọn, bấm lần nữa để bỏ chọn'
    const every = button('Chọn tất cả', 'plain', async () => {
      every.disabled = true
      if (!$('rest').hidden) say('Đang tải hết ảnh…')
      const ok = await grid.all()
      // Trong lúc chờ, khách có thể đã bấm Xong, Tải về hoặc Xoá.
      if (!bar || !bar.querySelector('[data-every]')) return
      if (ok) {
        boxes().forEach((x) => picked.add(x.value))
        mark()
      } else fail(new TypeError())
    }, $('rest').hidden && page.every((x) => x.checked))
    every.dataset.every = ''
    bar.replaceChildren(text, button('Tải về', 'main', () => withKey(download), !n), ...(up ? [button('Xoá', 'plain red', sure, !n)] : []),
      every,
      button('Bỏ chọn hết', 'plain', () => { picked.clear(); mark() }, !n), button('Xong', 'plain', stop))
  }
  function choose() {
    closePassword()
    $('parts').replaceChildren()
    say('')
    bar = document.createElement('div')
    bar.className = 'bar'
    document.body.append(bar)
    grid.classList.add('picking')
    $('pick').textContent = 'Thôi chọn'
    dress()
    mark()
  }
  /** Thêm ô chọn cho các ảnh chưa có. */
  function dress() {
    for (const li of grid.children) {
      if (li.querySelector('label')) continue
      const label = document.createElement('label')
      const tick = Object.assign(document.createElement('input'), { type: 'checkbox', value: li.querySelector('a').pathname.split('/').pop() })
      tick.onchange = () => {
        if (tick.checked) picked.add(tick.value)
        else picked.delete(tick.value)
        mark()
      }
      tick.setAttribute('aria-label', 'Chọn ' + li.querySelector('img').alt)
      tick.checked = picked.has(tick.value)
      label.append(tick, document.createElement('span'))
      li.append(label)
    }
  }
  // Có ảnh mới trong lúc đang chọn. Chỉ vẽ lại thanh khi nó không đang hỏi mật khẩu, xác nhận xoá hay tải ảnh.
  document.addEventListener('anh-moi', () => {
    if (!bar) return
    dress()
    if (bar.querySelector('[data-every]')) draw()
  })
  async function download() {
    say('Đang chuẩn bị…')
    const n = picked.size
    const r = await post('/key', { key, small: phone, items: direct, ids: [...picked] })
    if (!bar) return
    if (!r.parts.length) return fail(new Error('Các ảnh đã chọn không còn trong album.'))
    const back = button('Quay lại', 'plain', draw)
    const lack = n - r.parts.reduce((s, p) => s + p.shots, 0)
    // Điện thoại: lưu thẳng từng ảnh vào máy. Không làm được thì dùng file zip.
    const items = r.items.filter((x) => x.files.length)
    if (items.length === n && (phone ? direct || (!ios && n <= 60) : n === 1)) {
      items.forEach((x) => (x.on = true))
      return bar.replaceChildren(saver(items, HINT).box, back)
    }
    bar.replaceChildren(text, ...links(r.parts, r.pick), back)
    say((lack > 0 ? lack + unit + ' chưa có trong file tải, vì ảnh gốc đang được đưa lên hoặc ảnh vừa bị xoá. ' : '') + about(r.parts))
  }
  function sure() {
    const n = picked.size
    say('Xoá ' + n + ' ảnh khỏi album? Mọi người có link sẽ không xem được nữa. Muốn lấy lại, hãy báo người tổ chức trong 30 ngày.')
    const no = button('Quay lại', 'plain', draw)
    bar.replaceChildren(text, button('Xoá ' + n + ' ảnh', 'main', (e) => {
      e.target.disabled = true
      withKey(erase)
    }), no)
    no.focus()
  }
  async function erase() {
    say('Đang xoá…')
    await post('/trash', { key, ids: [...picked] })
    stop()
    // Vẽ lại cả trang, để số ảnh và kết quả tìm theo khuôn mặt đều đúng.
    location.reload()
  }
  $('pick').onclick = () => (bar ? stop() : choose())
  try {
    // Vừa mở lại trang trong lúc đang chọn.
    const old = JSON.parse(store('chon-') || 'null')
    if (Array.isArray(old)) {
      picked = new Set(old)
      choose()
    }
  } catch (e) {
    /* dữ liệu cũ hỏng: chọn lại từ đầu */
  }
}

/** a: { id, title, accent, ready, view, preview, total, fresh, endsAt }. Chưa có ảnh nào thì trang tự chờ. */
export function albumPage(a, nonce) {
  const src = (f) => `/a/${a.id}/${f}`
  const title = a.title || 'Ảnh của bạn'
  const missing = !a.ready.length || (a.fresh && a.ready.length < a.total)
  const figures = a.ready
    .map((f) => `<figure><img src="${src(a.view || f)}"${a.view ? ` data-full="${src(f)}"` : ''} alt="${esc(label(f).replace('Tải ', ''))}"><a class="btn plain" data-one="${f}" href="${src(f)}?dl=1" download="${f}">${label(f)}</a></figure>`)
    .join('')
  const until = a.endsAt ? new Date(a.endsAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : ''
  const body = `<h1>${esc(title)}</h1><div id="m" data-files="${a.ready.join(' ')}" data-wait="${missing ? 1 : ''}">${
    a.ready.length
      ? `<p>${a.ready.length} ảnh</p>
<button class="btn main" id="all">${a.ready.length > 1 ? 'Lưu tất cả ảnh' : 'Lưu ảnh'}</button>
<button class="btn plain" id="send" hidden>Gửi qua Zalo / chia sẻ</button>
<p class="tip" id="tip" role="status">${a.view ? 'Bấm nút để lưu ảnh gốc, giữ nguyên chất lượng.' : 'Có thể nhấn giữ từng ảnh để lưu.'}</p>${figures}
${missing ? '<p class="wait" role="status">Đang đưa thêm ảnh lên, trang tự cập nhật.</p>' : ''}`
      : a.preview
        ? `<figure><img src="${src(a.view)}" alt="Ảnh xem trước"></figure><p class="wait" id="tip" role="status">Ảnh gốc đang được đưa lên. Nút lưu ảnh sẽ tự hiện, bạn cứ để nguyên trang này.</p>`
        : `<div class="dot"></div><p id="tip" role="status">Ảnh đang được đưa lên. Trang sẽ tự mở khi có ảnh, bạn cứ để nguyên trang này.</p>`
  }${until && a.ready.length ? `<p class="foot">Ảnh được giữ đến ngày ${until}. Hãy lưu về máy trước ngày đó.</p>` : ''}</div>`
  return shell(title, a.accent, body, `<script nonce="${nonce}">(${client})(${JSON.stringify(a.id)}, (${device})())</script>`)
}

/** Máy của khách lưu ảnh được bằng cách nào. Chạy trên máy của khách. */
function device() {
  // Trang web không được ghi thẳng vào thư viện ảnh. iPhone: tải về thì ảnh vào ứng dụng Tệp, nên phải mở bảng
  // chia sẻ, trong đó có mục "Lưu hình ảnh". Android: tải về là ảnh hiện trong thư viện.
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const phone = ios || /Android/.test(navigator.userAgent)
  // iOS 16 mở được bảng chia sẻ nhưng thiếu mục Lưu hình ảnh (lỗi WebKit 255544): chỉ cho nhấn giữ ảnh.
  const old = ios && Number((/(?:OS |Version\/)(\d+)/.exec(navigator.userAgent) || [])[1]) < 17
  let canShare = false
  try {
    canShare = phone && !old && !!navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] })
  } catch (e) {
    /* trình duyệt không có bảng chia sẻ */
  }
  return { ios, phone, canShare }
}

/** Chạy trên điện thoại của khách. */
function client(id, { ios, canShare }) {
  const $ = (s) => document.getElementById(s)
  const names = () => ($('m').dataset.files || '').split(' ').filter(Boolean)
  const HOLD = 'Nhấn giữ ảnh, rồi chọn Lưu vào Ảnh (hoặc Lưu hình ảnh).'
  /** Ảnh đã tải sẵn. Phải có trước khi bấm: iPhone chỉ mở bảng chia sẻ ngay trong lúc bấm. */
  const ready = new Map()
  const tip = (t) => ($('tip').textContent = t)
  async function load(n) {
    for (let i = 0; i < 3 && !ready.has(n); i++) {
      try {
        const r = await fetch('/a/' + id + '/' + n)
        if (!r.ok) throw new Error('http')
        const b = await r.blob()
        ready.set(n, new File([b], n, { type: b.type }))
      } catch (e) {
        await new Promise((done) => setTimeout(done, 1500))
      }
    }
  }
  /** Gọi thẳng trong lúc bấm, không chờ gì trước navigator.share. */
  function share(list) {
    const files = list.map((n) => ready.get(n)).filter(Boolean)
    if (files.length < list.length) return tip(ios ? 'Ảnh đang tải, bấm lại sau vài giây. ' + HOLD : 'Ảnh đang tải, bấm lại sau vài giây.')
    navigator.share({ files }).catch((e) => {
      if (e && e.name === 'AbortError') return
      tip(ios ? 'Chưa mở được bảng lưu ảnh. ' + HOLD : 'Chưa chia sẻ được, hãy lưu ảnh về máy rồi gửi.')
    })
  }
  async function download(list) {
    for (const n of list) {
      const a = document.createElement('a')
      a.href = '/a/' + id + '/' + n + '?dl=1'
      a.download = n
      document.body.append(a)
      a.click()
      a.remove()
      await new Promise((r) => setTimeout(r, 700))
    }
  }
  function wire() {
    const all = $('all')
    if (!all) return
    const list = names()
    if (ios) {
      document.querySelectorAll('[data-one]').forEach((a) => {
        a.textContent = a.textContent.replace('Tải', 'Lưu')
        a.onclick = (e) => {
          e.preventDefault()
          if (canShare) share([a.dataset.one])
        }
        // Trình duyệt trong Zalo, Facebook có thể không có bảng chia sẻ: chỉ còn cách nhấn giữ ảnh.
        if (!canShare) a.hidden = true
      })
      if (!canShare) {
        all.hidden = true
        // Nhấn giữ là lưu đúng ảnh đang hiện, nên phải hiện file gốc thay cho bản xem nhẹ.
        document.querySelectorAll('[data-full]').forEach((i) => (i.src = i.dataset.full))
        return tip(HOLD)
      }
      tip('Bấm nút rồi chọn Lưu hình ảnh, ảnh sẽ vào ứng dụng Ảnh.')
    } else if (canShare) {
      $('send').hidden = false
      $('send').onclick = () => share(list)
    }
    all.onclick = () => (ios ? share(list) : download(list))
    if (!canShare) return
    const text = all.textContent
    const step = () => {
      const n = list.filter((x) => ready.has(x)).length
      if (ios) {
        all.disabled = n < list.length
        all.textContent = all.disabled ? 'Đang chuẩn bị ảnh ' + n + '/' + list.length + '…' : text
      }
    }
    step()
    Promise.all(list.map((n) => load(n).then(step))).then(() => {
      if (!ios || !all.disabled) return
      all.disabled = false
      all.textContent = text
    })
  }
  wire()
  // Chờ ảnh còn thiếu: hỏi dày lúc đầu rồi thưa dần, dừng khi trang bị ẩn.
  const started = Date.now()
  const again = () => setTimeout(check, Date.now() - started < 120000 ? 3000 : 15000)
  async function check() {
    if (!$('m').dataset.wait) return
    if (Date.now() - started > 3600000) {
      if (!names().length) $('tip').textContent = 'Ảnh vẫn chưa lên. Hãy mở lại link này sau.'
      return
    }
    if (!document.hidden) {
      try {
        const r = await fetch(location.href, { cache: 'no-store' })
        const doc = new DOMParser().parseFromString(await r.text(), 'text/html')
        const next = doc.getElementById('m')
        if (!next) return location.reload()
        if (next.dataset.files !== $('m').dataset.files || next.dataset.wait !== $('m').dataset.wait) {
          document.title = doc.title
          document.querySelector('h1').textContent = doc.querySelector('h1').textContent
          document.documentElement.style.cssText = doc.querySelector('style').textContent.match(/:root\{([^}]*)\}/)[1]
          $('m').replaceWith(document.importNode(next, true))
          wire()
        }
      } catch (e) {
        /* mất mạng: lần sau thử lại */
      }
    }
    again()
  }
  again()
}
