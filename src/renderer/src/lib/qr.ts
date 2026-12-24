import QRCode from 'qrcode'

/** Mã QR mở thẳng GIF ghép từ khung trên Google Drive. Chế độ QR trong mạng thì không cần: trang tải ảnh đã có sẵn GIF. */
export async function gifQr(sessionId: string, width: number): Promise<string | null> {
  const link = await window.ronbooth.share.driveLink(sessionId, 'gif')
  return link ? QRCode.toDataURL(link, { margin: 1, width }) : null
}

/**
 * Mã QR tải ảnh của một lượt chụp. Chế độ Google Drive: chờ link Drive (có thể mất vài chục giây),
 * không lấy được thì quay về trang trên máy này. `note` báo trạng thái để hiện cho khách.
 */
export async function sessionQr(
  sessionId: string,
  width: number,
  note: (text: string | null) => void
): Promise<{ qr: string | null; viaDrive: boolean }> {
  const s = await window.ronbooth.settings.get()
  if (s.share.qrSource === 'drive') {
    note('Đang đưa ảnh lên Google Drive…')
    const link = await window.ronbooth.share.driveLink(sessionId)
    if (link) {
      note(null)
      return { qr: await QRCode.toDataURL(link, { margin: 1, width }), viaDrive: true }
    }
    note('Chưa lấy được link Google Drive, quét mã này khi đã vào Wi‑Fi tại quầy.')
  }
  const url = await window.ronbooth.share.urlFor(sessionId)
  return { qr: url ? await QRCode.toDataURL(url, { margin: 1, width }) : null, viaDrive: false }
}
