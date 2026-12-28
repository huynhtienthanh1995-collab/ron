package vn.ron.mayanh;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** Làm ảnh nhỏ để xem ngay trên điện thoại, NAS không phải xử lý ảnh. File gốc không bị đụng tới. */
final class Images implements Uploader.Shrinker {
  @Override public byte[] shrink(File f, int side, int quality) throws IOException {
    BitmapFactory.Options o = new BitmapFactory.Options();
    o.inJustDecodeBounds = true;
    BitmapFactory.decodeFile(f.getPath(), o);
    int big = Math.max(o.outWidth, o.outHeight);
    if (big <= 0) throw new IllegalArgumentException(f.getName());
    o = new BitmapFactory.Options();
    // Đọc ở cỡ vừa đủ lớn hơn cỡ cần, rồi thu mịn xuống.
    for (o.inSampleSize = 1; big / (o.inSampleSize * 2) >= side; o.inSampleSize *= 2) { }
    Bitmap b = BitmapFactory.decodeFile(f.getPath(), o);
    if (b == null) throw new IllegalArgumentException(f.getName());
    Matrix m = new Matrix();
    float k = Math.min(1f, side / (float) Math.max(b.getWidth(), b.getHeight()));
    m.postScale(k, k);
    m.postRotate(turn(f));
    Bitmap out = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
    ByteArrayOutputStream to = new ByteArrayOutputStream();
    boolean ok = out.compress(Bitmap.CompressFormat.JPEG, quality, to);
    if (out != b) out.recycle();
    b.recycle();
    if (!ok) throw new IOException("Không tạo được ảnh xem trước.");
    return to.toByteArray();
  }

  private static int turn(File f) {
    try {
      switch (new ExifInterface(f.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
        case 3: return 180;
        case 6: return 90;
        case 8: return 270;
        default: return 0;
      }
    } catch (IOException e) {
      return 0;
    }
  }

  private static SimpleDateFormat clock() {
    // Giờ trên máy ảnh, coi là giờ Việt Nam như trang web.
    SimpleDateFormat d = new SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.ROOT);
    d.setTimeZone(TimeZone.getTimeZone("GMT+07:00"));
    d.setLenient(false);
    return d;
  }

  static String stamp(long at) { return clock().format(new Date(at)); }

  @Override public long takenAt(File f) {
    try {
      ExifInterface x = new ExifInterface(f.getPath());
      String s = x.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL);
      if (s == null) s = x.getAttribute(ExifInterface.TAG_DATETIME);
      if (s == null) return 0;
      Date t = clock().parse(s);
      return t == null ? 0 : Math.max(0, t.getTime());
    } catch (Exception e) {
      return 0;
    }
  }
}
