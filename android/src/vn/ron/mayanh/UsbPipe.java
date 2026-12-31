package vn.ron.mayanh;

import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import java.io.IOException;

/** Cổng USB của máy ảnh trên Android. */
final class UsbPipe implements Ptp.Pipe {
  /** Android 8 chỉ chuyển được 16 KB mỗi lần. */
  private static final int STEP = Build.VERSION.SDK_INT >= 28 ? Ptp.BLOCK : 16384;
  private final UsbDeviceConnection usb;
  private final UsbInterface face;
  private UsbEndpoint in, out, ev;
  private volatile boolean closed;

  static UsbDevice find(UsbManager m) {
    UsbDevice other = null;
    for (UsbDevice d : m.getDeviceList().values()) {
      for (int i = 0; i < d.getInterfaceCount(); i++) if (d.getInterface(i).getInterfaceClass() == UsbConstants.USB_CLASS_STILL_IMAGE) return d;
      // Máy ảnh của các hãng này đang ở chế độ ổ đĩa: vẫn nhận ra để nhắc đổi chế độ.
      int v = d.getVendorId();
      if (v == Camera.SONY || v == Camera.LUMIX || v == Camera.CANON || v == Camera.LEICA) other = d;
    }
    return other;
  }

  private static String wrongMode(int vendor) {
    switch (vendor) {
      case Camera.SONY: return "Máy Sony đang ở chế độ ổ đĩa USB. Chọn Remote Shooting (hoặc PC Remote) trên màn hình máy ảnh khi cắm cáp.";
      case Camera.LUMIX: return "Máy Lumix đang ở chế độ ổ đĩa USB. Chọn PC(Tether) trên màn hình máy ảnh khi cắm cáp.";
      case Camera.LEICA: return "Máy Leica chưa ở chế độ PTP. Trên máy chọn USB Mode là PTP rồi rút cáp cắm lại.";
      default: return "Máy ảnh chưa cho kết nối. Tắt Wi-Fi trên máy ảnh, tắt mở lại máy rồi cắm lại cáp.";
    }
  }

  UsbPipe(UsbManager m, UsbDevice d) throws IOException {
    UsbInterface found = null;
    for (int i = 0; i < d.getInterfaceCount() && found == null; i++) {
      UsbInterface f = d.getInterface(i);
      if (f.getInterfaceClass() != UsbConstants.USB_CLASS_STILL_IMAGE) continue;
      in = out = ev = null;
      for (int k = 0; k < f.getEndpointCount(); k++) {
        UsbEndpoint e = f.getEndpoint(k);
        boolean into = e.getDirection() == UsbConstants.USB_DIR_IN;
        if (e.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK) {
          if (into) in = e;
          else out = e;
        } else if (e.getType() == UsbConstants.USB_ENDPOINT_XFER_INT && into) ev = e;
      }
      if (in != null && out != null) found = f;
    }
    if (found == null) throw new Camera.Stop(wrongMode(d.getVendorId()));
    face = found;
    usb = m.openDevice(d);
    if (usb == null) throw new IOException("Không mở được cổng USB.");
    if (!usb.claimInterface(face, true)) {
      usb.close();
      throw new IOException("Ứng dụng khác đang giữ máy ảnh. Đóng app của hãng máy ảnh rồi cắm lại cáp.");
    }
  }

  @Override public int packetSize() { return in.getMaxPacketSize(); }

  @Override public void write(byte[] data, int length) throws IOException {
    int n = usb.bulkTransfer(out, data, length, 10000);
    if (n != length) throw new IOException("Máy ảnh không nhận lệnh.");
  }

  @Override public int read(byte[] into, int length) throws IOException {
    int n = usb.bulkTransfer(in, into, Math.min(length, STEP), 20000);
    if (n < 0) throw new IOException("Máy ảnh không trả lời.");
    return n;
  }

  @Override public void reset() {
    // Lệnh "đặt lại" của lớp máy ảnh, rồi bỏ trạng thái kẹt ở hai đầu.
    usb.controlTransfer(0x21, 0x66, 0, face.getId(), null, 0, 5000);
    usb.controlTransfer(0x02, 1, 0, in.getAddress(), null, 0, 1000);
    usb.controlTransfer(0x02, 1, 0, out.getAddress(), null, 0, 1000);
  }

  /** Chờ một sự kiện của máy ảnh; trả về mã và tham số đầu, null khi chưa có gì. */
  int[] event() {
    if (ev == null || closed) return null;
    byte[] b = new byte[Math.max(64, ev.getMaxPacketSize())];
    int n = usb.bulkTransfer(ev, b, b.length, 1000);
    return n >= 12 ? new int[] {Ptp.u16(b, 6), n >= 16 ? (int) Ptp.u32(b, 12) : 0} : null;
  }

  boolean isClosed() { return closed; }

  void close() {
    closed = true;
    usb.releaseInterface(face);
    usb.close();
  }
}
