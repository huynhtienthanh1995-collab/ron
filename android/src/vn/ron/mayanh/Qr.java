package vn.ron.mayanh;

import android.graphics.Bitmap;
import io.nayuki.qrcodegen.QrCode;

/** Vẽ mã QR đen trên nền trắng, có viền trắng để máy nào cũng quét được. */
final class Qr {
  private static final int EDGE = 4;

  static Bitmap draw(String text, int side) {
    QrCode q = QrCode.encodeText(text, QrCode.Ecc.MEDIUM);
    int n = q.size + EDGE * 2, dot = Math.max(1, side / n), px = n * dot;
    int[] c = new int[px * px];
    for (int y = 0; y < px; y++) for (int x = 0; x < px; x++) c[y * px + x] = q.getModule(x / dot - EDGE, y / dot - EDGE) ? 0xff000000 : 0xffffffff;
    return Bitmap.createBitmap(c, px, px, Bitmap.Config.ARGB_8888);
  }

  /** Link của một ảnh, cùng tên miền với link album: …/e/<sự kiện> thành …/a/<ảnh>. */
  static String photoLink(String album, String id) {
    int at = album.lastIndexOf("/e/");
    return at < 0 ? "" : album.substring(0, at) + "/a/" + id;
  }
}
