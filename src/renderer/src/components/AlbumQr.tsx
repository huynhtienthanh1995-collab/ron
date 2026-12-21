import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

/** Mã QR mở album cả sự kiện (Google Drive, Synology Photos...). Khách cần có internet để mở. */
export default function AlbumQr({ url, size = 200 }: { url: string; size?: number }): React.JSX.Element | null {
  const [qr, setQr] = useState<string | null>(null)
  useEffect(() => {
    void QRCode.toDataURL(url, { margin: 1, width: size * 2 }).then(setQr)
  }, [url, size])
  if (!qr) return null
  return (
    <div className="album-qr">
      <img src={qr} alt="QR album" style={{ width: size, height: size }} />
      <p>Quét để xem album ảnh cả sự kiện</p>
    </div>
  )
}
