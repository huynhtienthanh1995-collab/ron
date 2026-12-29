package vn.ron.mayanh;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/** Làm ảnh nhỏ để xem ngay trên điện thoại, NAS không phải xử lý ảnh. File gốc không bị đụng tới. */
final class Images implements Uploader.Shrinker {
  private static final int VIEW = 2048, THUMB = 480;

  @Override public byte[][] small(File f) throws IOException {
    Bitmap view = open(f, VIEW);
    Bitmap thumb = scale(view, THUMB, 0);
    try {
      return new byte[][] {jpeg(view, 85), jpeg(thumb, 80)};
    } finally {
      if (thumb != view) thumb.recycle();
      view.recycle();
    }
  }

  private static final String[] KEEP = {ExifInterface.TAG_MAKE, ExifInterface.TAG_MODEL, ExifInterface.TAG_DATETIME, ExifInterface.TAG_DATETIME_ORIGINAL, ExifInterface.TAG_EXPOSURE_TIME, ExifInterface.TAG_F_NUMBER, ExifInterface.TAG_ISO_SPEED_RATINGS, ExifInterface.TAG_FOCAL_LENGTH};

  @Override public boolean fit(File f, int side) throws IOException {
    BitmapFactory.Options o = new BitmapFactory.Options();
    o.inJustDecodeBounds = true;
    BitmapFactory.decodeFile(f.getPath(), o);
    if (Math.max(o.outWidth, o.outHeight) <= side || !"image/jpeg".equals(o.outMimeType)) return false;
    File to = new File(f.getParentFile(), "thu-nho-" + Thread.currentThread().getName() + ".part");
    try {
      Bitmap b = open(f, side);
      java.io.OutputStream out = Store.synced(to);
      try {
        if (!b.compress(Bitmap.CompressFormat.JPEG, 92, out)) throw new IOException("Không thu nhỏ được ảnh.");
      } finally {
        out.close();
        b.recycle();
      }
      ExifInterface old = new ExifInterface(f.getPath()), now = new ExifInterface(to.getPath());
      for (String k : KEEP) if (old.getAttribute(k) != null) now.setAttribute(k, old.getAttribute(k));
      now.saveAttributes();
      return to.renameTo(f);
    } catch (OutOfMemoryError e) {
      // Điện thoại ít bộ nhớ: gửi ảnh gốc còn hơn không gửi.
      return false;
    } finally {
      to.delete();
    }
  }

  /** Bitmap cho Retouch: đọc và ghi thẳng từng vùng, không chép cả ảnh ra. */
  static final class Pixels implements Retouch.Pixels {
    private final Bitmap b;
    Pixels(Bitmap b) { this.b = b; }
    @Override public int width() { return b.getWidth(); }
    @Override public int height() { return b.getHeight(); }
    @Override public void get(int[] to, int x, int y, int w, int h) { b.getPixels(to, 0, w, x, y, w, h); }
    @Override public void set(int[] from, int x, int y, int w, int h) { b.setPixels(from, 0, w, x, y, w, h); }
  }

  static List<Face> faces(FaceFinder finder, Bitmap b) {
    int w = b.getWidth(), h = b.getHeight();
    int[] d = new int[w * h];
    b.getPixels(d, 0, w, 0, 0, w, h);
    return finder.find(d, w, h);
  }

  static File sample(android.content.Context c) { return new File(c.getFilesDir(), "mau.jpg"); }

  /** Giữ một bản nhỏ của ảnh chưa chỉnh gần nhất, để xem thử khi đặt mức trong Cài đặt. */
  void sample(android.content.Context c, File f) throws IOException {
    File to = sample(c);
    if (System.currentTimeMillis() - to.lastModified() < 30000) return;
    Bitmap b = open(f, 1200);
    File temp = new File(to.getPath() + ".part");
    java.io.OutputStream out = Store.synced(temp);
    try {
      b.compress(Bitmap.CompressFormat.JPEG, 90, out);
    } finally {
      out.close();
      b.recycle();
    }
    temp.renameTo(to);
  }

  /** Chỉnh ảnh `f` rồi ghi JPEG vào `to`; `f` giữ nguyên. finder null thì bỏ qua phần trang điểm. */
  void edit(File f, File to, int side, Tune t, FaceFinder finder, Log log) throws IOException {
    int turn = turn(f);
    List<Face> faces = new ArrayList<Face>();
    if (t.makeup() && finder != null) {
      Bitmap v = open(f, FaceFinder.SIDE);
      for (Face x : t.chosen(faces(finder, v))) faces.add(x.unturn(turn));
      v.recycle();
    }
    BitmapFactory.Options o = new BitmapFactory.Options();
    o.inJustDecodeBounds = true;
    BitmapFactory.decodeFile(f.getPath(), o);
    int big = Math.max(o.outWidth, o.outHeight), sample = 1;
    if (big <= 0) throw new IllegalArgumentException(f.getName());
    if (side > 0) while (big / (sample * 2) >= side) sample *= 2;
    Bitmap b;
    try {
      b = mutable(f, sample, side);
    } catch (OutOfMemoryError e) {
      // Điện thoại ít bộ nhớ: gửi ảnh nhỏ hơn còn hơn không chỉnh được.
      log.add("thiếu bộ nhớ, thu nhỏ " + f.getName());
      b = mutable(f, sample * 2, side);
    }
    try {
      Retouch.apply(new Pixels(b), t, faces);
      java.io.OutputStream out = Store.synced(to);
      try {
        if (!b.compress(Bitmap.CompressFormat.JPEG, 95, out)) throw new IOException("Không ghi được ảnh đã chỉnh.");
      } finally {
        out.close();
      }
    } finally {
      b.recycle();
    }
    ExifInterface old = new ExifInterface(f.getPath()), now = new ExifInterface(to.getPath());
    for (String k : KEEP) if (old.getAttribute(k) != null) now.setAttribute(k, old.getAttribute(k));
    now.setAttribute(ExifInterface.TAG_ORIENTATION, String.valueOf(turn == 90 ? 6 : turn == 180 ? 3 : turn == 270 ? 8 : 1));
    now.saveAttributes();
    java.io.RandomAccessFile r = new java.io.RandomAccessFile(to, "rw");
    try {
      r.getFD().sync();
    } finally {
      r.close();
    }
  }

  private static Bitmap mutable(File f, int sample, int side) {
    BitmapFactory.Options o = new BitmapFactory.Options();
    o.inPreferredColorSpace = android.graphics.ColorSpace.get(android.graphics.ColorSpace.Named.SRGB);
    o.inMutable = true;
    o.inSampleSize = sample;
    Bitmap b = BitmapFactory.decodeFile(f.getPath(), o);
    if (b == null) throw new IllegalArgumentException(f.getName());
    if (side > 0 && Math.max(b.getWidth(), b.getHeight()) > side) {
      Bitmap s = scale(b, side, 0);
      if (s != b) b.recycle();
      b = s;
    }
    if (b.isMutable() && b.getConfig() == Bitmap.Config.ARGB_8888) return b;
    Bitmap c = b.copy(Bitmap.Config.ARGB_8888, true);
    b.recycle();
    return c;
  }

  /** Đọc ảnh đã xoay đúng chiều, cạnh dài không quá `side`. */
  static Bitmap open(File f, int side) {
    BitmapFactory.Options o = new BitmapFactory.Options();
    o.inJustDecodeBounds = true;
    BitmapFactory.decodeFile(f.getPath(), o);
    int big = Math.max(o.outWidth, o.outHeight);
    if (big <= 0) throw new IllegalArgumentException(f.getName());
    o = new BitmapFactory.Options();
    o.inPreferredColorSpace = android.graphics.ColorSpace.get(android.graphics.ColorSpace.Named.SRGB);
    // Đọc ở cỡ vừa đủ lớn hơn cỡ cần, rồi thu mịn xuống.
    for (o.inSampleSize = 1; big / (o.inSampleSize * 2) >= side; o.inSampleSize *= 2) { }
    Bitmap b = BitmapFactory.decodeFile(f.getPath(), o);
    if (b == null) throw new IllegalArgumentException(f.getName());
    Bitmap out = scale(b, side, turn(f));
    if (out != b) b.recycle();
    return out;
  }

  private static Bitmap scale(Bitmap b, int side, int turn) {
    Matrix m = new Matrix();
    float k = Math.min(1f, side / (float) Math.max(b.getWidth(), b.getHeight()));
    m.postScale(k, k);
    m.postRotate(turn);
    return Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
  }

  private static byte[] jpeg(Bitmap b, int quality) throws IOException {
    ByteArrayOutputStream to = new ByteArrayOutputStream();
    if (!b.compress(Bitmap.CompressFormat.JPEG, quality, to)) throw new IOException("Không tạo được ảnh xem trước.");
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
