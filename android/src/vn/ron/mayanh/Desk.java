package vn.ron.mayanh;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Đường đi của ảnh mới: thẳng vào hàng gửi, hoặc qua bàn chỉnh trước. Mỗi chặng là một thư mục nên tắt app giữa chừng
 * không mất ảnh, không gửi ảnh chưa chỉnh và không chỉnh hai lần.
 */
final class Desk {
  /** Tắt; tự chỉnh mọi ảnh theo mức đã đặt; xem và chỉnh từng tấm. */
  static final int OFF = 0, AUTO = 1, EACH = 2;
  private static final String READY = "ra-";

  /** Hàng gửi lên web, ảnh app sẽ tự chỉnh, và ảnh chờ người dùng chỉnh. */
  final Store out, auto, wait;
  private final File levels;

  Desk(File root) {
    out = new Store(new File(root, "hang"));
    auto = new Store(new File(root, "tu-chinh"));
    wait = new Store(new File(root, "cho-chinh"));
    levels = new File(root, "muc");
  }

  /** Nơi nhận ảnh mới. */
  Store intake(int mode) { return mode == AUTO ? auto : mode == EACH ? wait : out; }

  /** Ảnh chọn lại lần nữa khi bản trước còn đang chờ ở một chặng nào đó. */
  boolean has(String event, String name, long at, long size) {
    for (Store s : new Store[] {out, auto, wait}) for (Store.Shot x : s.all()) if (x.event.equals(event) && x.at == at && x.name.equals(name) && x.file.length() == size) return true;
    return false;
  }

  /** Người dùng đã chỉnh xong: ghi mức riêng của ảnh rồi giao cho luồng chỉnh. */
  void send(Store.Shot s, String tune) throws IOException {
    if (!levels.isDirectory() && !levels.mkdirs()) throw new IOException("Không ghi được vào bộ nhớ điện thoại.");
    File temp = new File(levels, "tam.part");
    OutputStream o = Store.synced(temp);
    try {
      o.write(tune.getBytes("UTF-8"));
    } finally {
      o.close();
    }
    move(temp, level(s));
    move(s.file, new File(folder(auto, s.event), s.file.getName()));
  }

  private File level(Store.Shot s) { return new File(levels, s.event + "~" + s.file.getName()); }

  /** Mức riêng của ảnh, null thì dùng mức chung trong Cài đặt. */
  String tune(Store.Shot s) throws IOException {
    File f = level(s);
    if (!f.isFile()) return null;
    byte[] b = new byte[(int) f.length()];
    InputStream in = new FileInputStream(f);
    try {
      int n = 0;
      for (int r; n < b.length && (r = in.read(b, n, b.length - n)) > 0; ) n += r;
    } finally {
      in.close();
    }
    return new String(b, "UTF-8");
  }

  /** Bản đã chỉnh nằm trong `edited`. Đổi tên bản này trước rồi mới xoá ảnh cũ, để tắt giữa chừng thì recover() làm nốt. */
  void done(Store.Shot s, File edited) throws IOException {
    File ready = new File(s.file.getParentFile(), READY + s.file.getName());
    move(edited, ready);
    finish(ready);
  }

  /** Không chỉnh được: gửi ảnh như lúc chụp. */
  void pass(Store.Shot s) throws IOException {
    move(s.file, new File(folder(out, s.event), s.file.getName()));
    level(s).delete();
  }

  void drop(Store.Shot s) {
    s.file.delete();
    level(s).delete();
  }

  private void finish(File ready) throws IOException {
    String name = ready.getName().substring(READY.length());
    File old = new File(ready.getParentFile(), name);
    String event = ready.getParentFile().getName();
    if (old.exists() && !old.delete()) throw new IOException("Không xoá được ảnh cũ.");
    new File(levels, event + "~" + name).delete();
    // Ảnh đã chỉnh luôn là JPEG.
    move(ready, new File(folder(out, event), name.replaceAll("(?i)\\.png$", ".jpg")));
  }

  /** Làm nốt các ảnh dở dang từ lần chạy trước. */
  void recover() throws IOException {
    File[] events = auto.dir.listFiles();
    if (events == null) return;
    for (File e : events) {
      File[] all = e.listFiles();
      if (all != null) for (File f : all) if (f.getName().startsWith(READY)) finish(f);
    }
  }

  private static File folder(Store s, String event) throws IOException { return s.temp(event).getParentFile(); }

  private static void move(File a, File b) throws IOException { if (!a.renameTo(b)) throw new IOException("Không cất được ảnh vào điện thoại."); }
}
