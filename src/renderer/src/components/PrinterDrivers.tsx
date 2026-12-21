import { useEffect, useState } from 'react'
import { PRINTER_DRIVERS, type UsbPrinter } from '@shared/printer-drivers'

const isMac = navigator.userAgent.includes('Mac')

/** Mục "Cài driver máy in" trong tab Máy in. */
export function PrinterDrivers({ onChanged }: { onChanged: () => void }): React.JSX.Element {
  const [usb, setUsb] = useState<UsbPrinter[] | null>(null)
  const [scanning, setScanning] = useState(false)
  const scan = async (): Promise<void> => {
    setScanning(true)
    setUsb(await window.ronbooth.printer.usbDevices())
    setScanning(false)
    onChanged()
  }
  useEffect(() => {
    if (isMac) void scan()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className="driver-box">
      <h3>Cài driver máy in</h3>
      {isMac && (
        <>
          <div className="row">
            <b>Máy in đang cắm USB</b>
            <button className="ghost" disabled={scanning} onClick={() => void scan()}>
              {scanning ? 'Đang dò…' : 'Dò lại'}
            </button>
          </div>
          {usb && usb.length === 0 && !scanning && <p className="hint">Không thấy máy in nào cắm USB. Bật máy in, cắm cáp rồi bấm Dò lại.</p>}
          {usb?.map((p) => (
            <div key={p.uri} className="driver-row">
              <span>
                {p.name} {p.installed ? <span className="ok-tag">Đã cài, dùng được</span> : <span className="warn-tag">Chưa có driver</span>}
              </span>
              {!p.installed &&
                (p.driverId ? (
                  <button onClick={() => void window.ronbooth.printer.openDriverPage(p.driverId!)}>Tải driver</button>
                ) : (
                  <button onClick={() => void window.ronbooth.printer.openSystemSettings()}>Thêm máy in</button>
                ))}
            </div>
          ))}
        </>
      )}
      <p className="hint">Chọn hãng để mở trang tải driver chính hãng, tải bản cho {isMac ? 'macOS' : 'Windows'} rồi chạy file cài.</p>
      {PRINTER_DRIVERS.map((d) => (
        <div key={d.id} className="driver-row">
          <span>
            <b>{d.brand}</b> <span className="hint">{d.models}</span>
            {d.note && <span className="hint driver-note">{d.note}</span>}
          </span>
          <button className="ghost" onClick={() => void window.ronbooth.printer.openDriverPage(d.id)}>
            Trang tải driver
          </button>
        </div>
      ))}
      <p className="hint">
        Cài driver xong, nếu máy in chưa hiện trong danh sách ở trên thì bấm{' '}
        <button className="link" onClick={() => void window.ronbooth.printer.openSystemSettings()}>
          mở Cài đặt máy in
        </button>{' '}
        để thêm, rồi quay lại đây chọn máy in.
      </p>
    </div>
  )
}
