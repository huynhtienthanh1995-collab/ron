package vn.ron.mayanh;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Ảnh chờ lên web, nằm trong bộ nhớ riêng của app: hàng/<mã sự kiện>/<giờ nhận>~<tên ảnh>. Tắt app hay hết pin vẫn còn. */
final class Store {
  static final class Shot {
    final File file;
    final String event, name;
    final long at;
    Shot(File file) {
      this.file = file;
      event = file.getParentFile().getName();
      int cut = file.getName().indexOf('~');
      at = Long.parseLong(file.getName().substring(0, cut));
      name = file.getName().substring(cut + 1);
    }
  }

  private final File dir;
  private long lastAt;

  Store(File dir) { this.dir = dir; }

  /** Nơi nhận ảnh cho một sự kiện. File tạm chỉ thành ảnh chờ khi đã về đủ. */
  File temp(String event) throws IOException { return temp(event, "dang-nhan"); }

  /** Mỗi nguồn ảnh một file tạm riêng, vì máy ảnh và ảnh chọn có thể tới cùng lúc. */
  File temp(String event, String from) throws IOException {
    File d = new File(dir, event);
    if (!d.isDirectory() && !d.mkdirs()) throw new IOException("Không ghi được vào bộ nhớ điện thoại.");
    return new File(d, from + ".part");
  }

  synchronized void keep(File temp, String name) throws IOException {
    lastAt = Math.max(lastAt + 1, System.currentTimeMillis());
    if (!temp.renameTo(new File(temp.getParentFile(), lastAt + "~" + name))) throw new IOException("Không cất được ảnh vào điện thoại.");
  }

  /** Ảnh có sẵn: giữ giờ của file, để chọn lại lần nữa máy chủ biết là ảnh cũ. Trả về false nếu ảnh đã nằm trong hàng chờ. */
  synchronized boolean keep(File temp, String name, long at) throws IOException {
    for (File to; ; at++) {
      to = new File(temp.getParentFile(), at + "~" + name);
      if (to.exists()) {
        if (to.length() == temp.length()) return false;
        continue;
      }
      if (!temp.renameTo(to)) throw new IOException("Không cất được ảnh vào điện thoại.");
      return true;
    }
  }

  List<Shot> all() {
    List<Shot> out = new ArrayList<Shot>();
    File[] events = dir.listFiles();
    if (events == null) return out;
    for (File e : events) {
      File[] files = e.listFiles();
      if (files == null) continue;
      Arrays.sort(files);
      for (File f : files) if (f.getName().matches("\\d+~.+")) out.add(new Shot(f));
    }
    return out;
  }

  static OutputStream synced(final File f) throws IOException {
    final FileOutputStream o = new FileOutputStream(f);
    return new java.io.BufferedOutputStream(o, 65536) {
      private boolean closed;
      @Override public void close() throws IOException {
        if (closed) return;
        closed = true;
        flush();
        o.getFD().sync();
        o.close();
      }
    };
  }
}
