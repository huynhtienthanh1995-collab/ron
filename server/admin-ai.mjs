// Mục "Nhân vật đặt riêng" của trang quản lý: chạy trong trình duyệt, dùng chung esc(), $, call(), auth() với admin-page.mjs.
export const aiJs = String.raw`
/** Thu nhỏ ảnh rồi đổi sang JPEG, để gửi nhanh và nhẹ cho AI. */
async function smallJpeg(blob, side, quality) {
  const img = await createImageBitmap(blob)
  const k = Math.min(1, side / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  const x = c.getContext('2d')
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height)
  x.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Không đọc được ảnh này.')), 'image/jpeg', quality))
}

function castCard(keySet) {
  const REFS = ['mau1', 'mau2', 'mau3']
  const card = $('<div style="background:var(--panel);border-radius:12px;padding:16px;margin-bottom:16px;display:flex;flex-direction:column;gap:12px;max-width:640px"><b>Nhân vật đặt riêng</b>'
    + '<div class="small">Khách thuê booth đặt nhân vật trước sự kiện thì tạo ở đây. Tạo xong, mở sự kiện (trên booth, hoặc Booth từ xa, mục Sự kiện) và đánh dấu nhân vật. Nhân vật riêng chỉ hiện ở sự kiện có đánh dấu.</div><div data-list></div><div><button class="pri" data-new>+ Tạo nhân vật</button></div></div>').firstChild
  const list = card.querySelector('[data-list]'), add = card.querySelector('[data-new]')
  const thumb = (src, w) => src ? '<img alt="" src="' + src + '" style="width:' + w + 'px;height:' + Math.round(w * 2 / 3) + 'px;object-fit:cover;border-radius:8px">' : ''
  const put = async (id, kind, blob) => {
    const r = await fetch('/api/admin/ai-own-file?id=' + id + '&loai=' + kind, { method: 'POST', headers: { authorization: auth(), 'content-type': 'image/jpeg' }, body: blob })
    if (!r.ok) throw new Error((await r.json()).error)
  }
  async function draw() {
    const { characters } = await call('GET', '/api/admin/ai-own')
    add.hidden = false
    list.replaceChildren(...characters.map(c => {
      const r = $('<div style="display:flex;gap:12px;align-items:center;border-top:1px solid var(--line);padding:10px 0">' + (thumb(c.image, 90) || '<div class="small" style="width:90px">Chưa có ảnh</div>') + '<div style="flex:1;min-width:0"><b>' + esc(c.label) + '</b><div class="small" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(c.text) + '</div></div><button data-e>Sửa</button><button data-x>Xoá</button></div>').firstChild
      r.querySelector('[data-e]').onclick = () => edit(c)
      r.querySelector('[data-x]').onclick = async () => { if (confirm('Xoá nhân vật "' + c.label + '"? Sự kiện đang dùng nhân vật này sẽ không còn thấy nữa.')) { await call('POST', '/api/admin/ai-own-remove', { id: c.id }); draw() } }
      return r
    }))
  }
  function edit(c) {
    add.hidden = true
    let id = c.id || '', busy = false
    /** Ảnh mẫu mới chọn, chưa gửi; null là bỏ ảnh cũ. */
    const changed = {}
    const f = $('<div style="display:flex;flex-direction:column;gap:10px"><label>Tên hiện trên booth<input data-l maxlength="40" style="display:block;width:100%;margin-top:6px" value="' + esc(c.label || '') + '" placeholder="Ví dụ: Phi hành đoàn Ron"></label>'
      + '<label>Mô tả cho AI: trang phục, phụ kiện, bối cảnh<textarea data-t rows="4" maxlength="600" style="display:block;width:100%;margin-top:6px;font:inherit;color:#eee;background:#0d0d10;border:1px solid var(--line);border-radius:8px;padding:7px 10px" placeholder="Ví dụ: tiếp viên hàng không áo dài xanh ngọc, khăn lụa vàng, đứng trong khoang máy bay hạng thương gia">' + esc(c.text || '') + '</textarea></label>'
      + '<div><div>Ảnh mẫu tham khảo (không bắt buộc, tối đa 3)</div><div class="small">Ảnh trang phục, đạo cụ hoặc bối cảnh. AI nhìn các ảnh này cùng với mô tả. Ảnh được gửi tới Google, chỉ dùng ảnh bạn có quyền dùng.</div><div data-refs style="display:flex;flex-wrap:wrap;gap:12px;margin-top:8px"></div></div>'
      + '<div class="acts"><button class="pri" data-try>Lưu và tạo ảnh thử</button><button data-save>Lưu</button><button data-back>Đóng</button></div><div class="small" data-say role="status">Mỗi ảnh thử tốn khoảng 1.300đ và tính vào số ảnh trong ngày.</div><div data-out></div></div>').firstChild
    const q = s => f.querySelector(s)
    const say = t => { q('[data-say]').textContent = t }
    const refs = { ...(c.refs || {}) }
    function drawRefs() {
      q('[data-refs]').replaceChildren(...REFS.map((k, i) => {
        const r = $('<div style="display:flex;flex-direction:column;gap:6px;width:150px">' + (thumb(refs[k], 150) || '<div class="small" style="height:100px;border:1px dashed var(--line);border-radius:8px;display:grid;place-items:center">Ảnh ' + (i + 1) + '</div>') + '<div class="acts"><button data-a>' + (refs[k] ? 'Đổi' : 'Chọn ảnh') + '</button>' + (refs[k] ? '<button data-d>Bỏ</button>' : '') + '</div></div>').firstChild
        r.querySelector('[data-a]').onclick = async () => {
          const [file] = await chooseFile('image/png,image/jpeg,image/webp')
          if (!file) return
          try { changed[k] = await smallJpeg(file, 1280, 0.88) } catch { return say('Không đọc được ảnh này. Hãy dùng ảnh JPG hoặc PNG.') }
          refs[k] = URL.createObjectURL(changed[k])
          drawRefs()
        }
        if (refs[k]) r.querySelector('[data-d]').onclick = () => { refs[k] = ''; changed[k] = null; drawRefs() }
        return r
      }))
    }
    const save = async () => {
      const r = await call('POST', '/api/admin/ai-own', { ...(id && { id }), label: q('[data-l]').value, text: q('[data-t]').value, drop: REFS.filter(k => changed[k] === null) })
      id = r.id
      for (const k of REFS) { if (changed[k]) await put(id, k, changed[k]); delete changed[k] }
    }
    const run = fn => async () => {
      if (busy) return
      busy = true
      for (const b of f.querySelectorAll('button')) b.disabled = true
      try { await fn() } catch (e) { say(e.message || 'Chưa làm được, thử lại nhé.') } finally { busy = false; for (const b of f.querySelectorAll('button')) b.disabled = false }
    }
    q('[data-save]').onclick = run(async () => { say('Đang lưu…'); await save(); await draw() })
    q('[data-back]').onclick = () => draw()
    q('[data-try]').onclick = run(async () => {
      say('Đang lưu…')
      await save()
      if (!keySet) return say('Đã lưu. Muốn tạo ảnh thử thì nhập khoá AI ở ô phía trên trước.')
      const job = await call('POST', '/api/admin/ai-own-try', { id })
      const from = Date.now()
      const tick = setInterval(() => say('AI đang vẽ trên người mẫu, thường mất khoảng một phút. Đã chờ ' + Math.round((Date.now() - from) / 1000) + ' giây.'), 1000)
      try {
        let r
        do r = await fetch('/api/admin/ai-own-try?id=' + job.id, { headers: { authorization: auth() } })
        while (r.status === 204 && Date.now() - from < 180000)
        if (r.status !== 200) throw new Error(r.status === 204 ? 'Lâu quá chưa xong, bạn thử lại nhé.' : (await r.json()).error)
        const photo = await r.blob()
        clearInterval(tick)
        const out = $('<div><img alt="Ảnh thử" style="width:100%;border-radius:10px"><div class="acts" style="margin-top:8px"><button class="pri">Dùng ảnh này trên booth</button></div></div>').firstChild
        out.querySelector('img').src = URL.createObjectURL(photo)
        out.querySelector('button').onclick = run(async () => { await put(id, 'anh', await smallJpeg(photo, 480, 0.82)); await draw() })
        q('[data-out]').replaceChildren(out)
        say('Chưa ưng thì sửa mô tả hoặc ảnh mẫu rồi tạo lại. Ưng rồi thì bấm nút dưới ảnh.')
      } finally { clearInterval(tick) }
    })
    drawRefs()
    list.replaceChildren(f)
  }
  add.onclick = () => edit({})
  draw().catch(() => {})
  return card
}
`
