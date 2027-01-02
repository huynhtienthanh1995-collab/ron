package vn.ron.mayanh;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.ColorSpace;
import android.graphics.ImageDecoder;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Đưa ảnh trong điện thoại vào hàng chờ: ảnh người dùng chọn, hoặc ảnh vừa chụp bằng app Camera. Ảnh gốc trong điện thoại không bị đụng tới. */
final class Importer {
  /** Chừa lại để điện thoại còn chụp được. */
  private static final long ROOM = 300L << 20;
  private final Context context;
  private final Desk desk;
  private final Images images = new Images();

  Importer(Context context, Desk desk) {
    this.context = context;
    this.desk = desk;
  }

  /** Chép một ảnh vào hàng chờ. Trả về false khi ảnh này đã có trong hàng chờ. */
  boolean bring(String event, Uri from) throws IOException {
    String name = "";
    long at = 0;
    Cursor c = null;
    try {
      c = context.getContentResolver().query(from, null, null, null, null);
      if (c != null && c.moveToFirst()) {
        int i = c.getColumnIndex("_display_name");
        if (i >= 0 && c.getString(i) != null) name = c.getString(i);
        i = c.getColumnIndex("date_modified");
        if (i >= 0) at = c.getLong(i) * 1000;
        i = c.getColumnIndex("last_modified");
        if (at == 0 && i >= 0) at = c.getLong(i);
      }
    } catch (RuntimeException e) {
      // App chứa ảnh không cho biết tên: vẫn lấy được ảnh.
    } finally {
      if (c != null) c.close();
    }
    Store store = desk.intake(ShootService.mode(context));
    File temp = store.temp(event, "chon");
    try {
      if (temp.getParentFile().getUsableSpace() < ROOM) throw new IOException("Điện thoại sắp hết chỗ trống. Đợi ảnh lên web bớt rồi thử lại.");
      InputStream in;
      try {
        in = context.getContentResolver().openInputStream(from);
      } catch (SecurityException e) {
        throw new IOException("Điện thoại không cho đọc ảnh này nữa. Hãy chọn lại.");
      }
      if (in == null) throw new IOException("Không mở được ảnh.");
      try {
        OutputStream out = Store.synced(temp);
        try {
          byte[] b = new byte[65536];
          for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        } finally {
          out.close();
        }
      } finally {
        in.close();
      }
      String ext = kind(temp);
      if (ext.isEmpty()) {
        convert(temp);
        ext = ".jpg";
      }
      name = name.replaceAll("[\\\\/:*?\"<>|~\\p{Cntrl}]", "_");
      if (name.isEmpty()) name = "anh-" + System.currentTimeMillis();
      if (!name.toLowerCase(java.util.Locale.ROOT).matches(ext.equals(".jpg") ? ".*\\.jpe?g" : ".*\\.png")) name = name.replaceAll("\\.\\w{1,5}$", "") + ext;
      if (at <= 0) at = images.takenAt(temp);
      if (at > 0 && desk.has(event, name, at, temp.length())) return false;
      return store.keep(temp, name, at > 0 ? at : System.currentTimeMillis());
    } finally {
      temp.delete();
    }
  }

  private static String kind(File f) throws IOException {
    InputStream in = new FileInputStream(f);
    try {
      int a = in.read(), b = in.read();
      return a == 0xff && b == 0xd8 ? ".jpg" : a == 0x89 && b == 'P' ? ".png" : "";
    } finally {
      in.close();
    }
  }

  /** HEIC và các loại khác: đổi sang JPEG giữ nguyên cỡ và giờ chụp, vì trang ảnh chỉ nhận JPG và PNG. */
  private void convert(File f) throws IOException {
    if (Build.VERSION.SDK_INT < 28) throw new IllegalArgumentException("Điện thoại này chỉ gửi được ảnh JPG và PNG.");
    long taken = images.takenAt(f);
    Bitmap b;
    try {
      b = ImageDecoder.decodeBitmap(ImageDecoder.createSource(f), new ImageDecoder.OnHeaderDecodedListener() {
        @Override public void onHeaderDecoded(ImageDecoder d, ImageDecoder.ImageInfo i, ImageDecoder.Source s) {
          d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
          d.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB));
        }
      });
    } catch (IOException e) {
      throw new IllegalArgumentException("Không đọc được loại ảnh này.");
    }
    OutputStream out = Store.synced(f);
    try {
      if (!b.compress(Bitmap.CompressFormat.JPEG, 95, out)) throw new IOException("Không đổi được ảnh sang JPG.");
    } finally {
      out.close();
      b.recycle();
    }
    if (taken > 0) {
      ExifInterface x = new ExifInterface(f.getPath());
      x.setAttribute(ExifInterface.TAG_DATETIME_ORIGINAL, Images.stamp(taken));
      x.setAttribute(ExifInterface.TAG_DATETIME, Images.stamp(taken));
      x.saveAttributes();
    }
  }

  // ---------- Ảnh vừa chụp bằng app Camera ----------
  private static final Uri ALL = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;

  /** Theo dõi thư mục ảnh chụp (DCIM), chỉ tính ảnh có sau lúc bắt đầu. */
  final class Fresh {
    private final long from;
    private final Set<Long> done = new HashSet<Long>();
    private Map<Long, Long> sizes = new HashMap<Long, Long>();

    Fresh() {
      long max = 0;
      Cursor c = resolver().query(ALL, new String[] {"_id"}, null, null, "_id DESC");
      if (c != null) {
        if (c.moveToFirst()) max = c.getLong(0);
        c.close();
      }
      from = max;
    }

    /** Ảnh mới đã ghi xong: dung lượng không đổi qua hai lần xem. */
    List<Uri> look() {
      List<Uri> out = new ArrayList<Uri>();
      String path = Build.VERSION.SDK_INT >= 29 ? "relative_path" : "_data";
      Map<Long, Long> now = new HashMap<Long, Long>();
      Cursor c = resolver().query(ALL, new String[] {"_id", "_size", path}, "_id > ?", new String[] {String.valueOf(from)}, "_id");
      if (c == null) return out;
      while (c.moveToNext()) {
        long id = c.getLong(0), size = c.getLong(1);
        String where = "/" + c.getString(2);
        if (done.contains(id) || !where.contains("/DCIM/") || where.toLowerCase(java.util.Locale.ROOT).contains("screenshot")) continue;
        Long old = sizes.get(id);
        if (size > 0 && old != null && old == size) {
          done.add(id);
          out.add(ContentUris.withAppendedId(ALL, id));
        } else now.put(id, size);
      }
      c.close();
      sizes = now;
      return out;
    }
  }

  private ContentResolver resolver() { return context.getContentResolver(); }
}
