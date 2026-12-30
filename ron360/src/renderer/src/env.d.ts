import type { Api } from '../../preload'
declare global {
  interface Window { ron: Api }
  /** Phần Web Bluetooth app dùng tới (TypeScript chưa có sẵn). */
  interface Navigator { bluetooth: { requestDevice(o: unknown): Promise<BleDevice> } }
  interface BleDevice { name?: string; gatt: { connect(): Promise<BleServer>; disconnect(): void } }
  interface BleServer { getPrimaryService(id: string | number): Promise<{ getCharacteristic(id: string): Promise<BleChar> }> }
  interface BleChar { readValue(): Promise<DataView>; writeValueWithResponse(b: BufferSource): Promise<void>; startNotifications(): Promise<BleChar> }
}
export {}
