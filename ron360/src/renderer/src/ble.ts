const uuid = (id: string): string => `b5f9${id}-aa8d-11e3-9046-0002a5d5c51b`

/** GoPro HERO11 chỉ phát Wi-Fi sau khi được bật qua Bluetooth. Trả về tên và mật khẩu mạng để nối máy tính vào. */
export async function openGoproWifi(): Promise<{ ssid: string; password: string }> {
  let dev: BleDevice
  try {
    dev = await navigator.bluetooth.requestDevice({ filters: [{ services: [0xfea6] }], optionalServices: [uuid('0001'), 0xfea6] })
  } catch {
    throw new Error('Không tìm thấy GoPro. Trên máy quay vào Preferences > Connections > Connect Device > Quik App rồi thử lại, và kiểm tra Bluetooth của máy tính đã bật.')
  }
  const gatt = await dev.gatt.connect()
  try {
    const wifi = await gatt.getPrimaryService(uuid('0001'))
    const read = async (id: string): Promise<string> => new TextDecoder().decode(await (await wifi.getCharacteristic(uuid(id))).readValue()).replace(/\0+$/, '')
    const ssid = await read('0002')
    const password = await read('0003')
    const ctl = await gatt.getPrimaryService(0xfea6)
    await (await ctl.getCharacteristic(uuid('0073'))).startNotifications()
    await (await ctl.getCharacteristic(uuid('0072'))).writeValueWithResponse(new Uint8Array([3, 0x17, 1, 1]))
    return { ssid, password }
  } finally {
    // Đợi lệnh tới máy quay rồi mới ngắt.
    setTimeout(() => dev.gatt.disconnect(), 1500)
  }
}
