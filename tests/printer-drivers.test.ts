import { describe, expect, it } from 'vitest'
import { findDriver } from '../src/shared/printer-drivers'

describe('nhận ra hãng máy in từ địa chỉ USB', () => {
  it('DNP, Mitsubishi, không rõ', () => {
    expect(findDriver('usb://Dai%20Nippon%20Printing/DS-RX1?serial=CB2D63217894')?.id).toBe('dnp')
    expect(findDriver('usb://MITSUBISHI/CP-D90D')?.id).toBe('mitsubishi')
    expect(findDriver('usb://Brother/DCP-T520W?serial=E1')?.id).toBe('brother')
    expect(findDriver('usb://Hewlett-Packard/hp%20LaserJet%201320%20series')).toBeUndefined()
  })
})
