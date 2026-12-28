package vn.ron.mayanh;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Random;
import org.json.JSONObject;

/** Thử phần đọc máy ảnh và phần đưa ảnh lên web trên máy tính. Tham số: địa chỉ máy chủ thử, mật khẩu quản lý. */
public final class Check {
  static int passed;
  static void is(String what, Object got, Object want) {
    if (!String.valueOf(got).equals(String.valueOf(want))) throw new AssertionError(what + ": được " + got + ", cần " + want);
    passed++;
  }

  static final class Got implements Camera.Shots {
    final Store store;
    final List<String> names = new ArrayList<String>(), skipped = new ArrayList<String>();
    File temp;
    Got(File dir) { store = new Store(dir); }
    @Override public OutputStream begin(String name) throws IOException { return Store.synced(temp = store.temp("sukien")); }
    @Override public void save(String name, long size) throws IOException {
      store.keep(temp, name);
      names.add(name);
    }
    @Override public void cancel() { temp.delete(); }
    @Override public void skipped(String name) { skipped.add(name); }
  }

  static File dir() throws IOException { return Files.createTempDirectory("ron").toFile(); }
  static final Camera.Clock FAST = new Camera.Clock() { @Override public void sleep(long ms) {} };
  static byte[] bytes(int n) {
    byte[] b = new byte[n];
    new Random(n).nextBytes(b);
    b[0] = (byte) 0xff;
    b[1] = (byte) 0xd8;
    b[2] = (byte) 0xff;
    return b;
  }
  static FakeCamera.Shot jpg(String n, int size) { return new FakeCamera.Shot(n, 0x3801, bytes(size)); }
  static Camera open(FakeCamera f, Got g) throws Exception { return Camera.open(f.sony ? Camera.SONY : Camera.LUMIX, new Ptp(f, new Log()), g, new Log(), FAST); }
  static void drain(Camera c) throws Exception { while (c.poll()) { } }

  static void camera() throws Exception {
    // Sony: nối đúng thứ tự, tự đổi nơi lưu, ảnh về nguyên vẹn kể cả khi tròn gói USB.
    FakeCamera f = new FakeCamera(true);
    f.stale();
    Got g = new Got(dir());
    Camera c = open(f, g);
    is("tên máy", c.model, "Sony ILCE-7M4");
    is("nơi lưu", f.target, 17);
    is("lời nhắc", c.hint, "");
    is("chưa chụp", c.poll(), false);
    int[] sizes = {3000000, 512 * 1024 - 12, 2 * 1024 * 1024 - 12, 500, 1012, 1023};
    for (int i = 0; i < sizes.length; i++) f.shoot(jpg("DSC0000" + i + ".JPG", sizes[i]));
    drain(c);
    List<Store.Shot> all = g.store.all();
    is("số ảnh", all.size(), sizes.length);
    for (int i = 0; i < sizes.length; i++) {
      is("tên", all.get(i).name, "DSC0000" + i + ".JPG");
      is("nguyên vẹn", Arrays.equals(Files.readAllBytes(all.get(i).file.toPath()), bytes(sizes[i])), true);
    }
    is("lỗi máy", f.errors, "[]");

    for (boolean sony : new boolean[] {true, false}) {
      f = new FakeCamera(sony);
      g = new Got(dir());
      c = open(f, g);
      f.shoot(new FakeCamera.Shot("A.ARW", 0xb101, bytes(1500000)), jpg("A.JPG", 40000));
      drain(c);
      is("bỏ RAW", g.skipped + " " + g.names + f.errors, "[A.ARW] [A.JPG][]");
    }

    f = new FakeCamera(true);
    f.odd = true;
    g = new Got(dir());
    c = open(f, g);
    f.shoot(jpg("B.JPG", 999));
    drain(c);
    is("bảng lạ vẫn lấy được ảnh", g.names, "[B.JPG]");

    // Rút cáp giữa chừng không để lại ảnh hỏng.
    f = new FakeCamera(true);
    g = new Got(dir());
    c = open(f, g);
    f.shoot(jpg("C.JPG", 3000000));
    final FakeCamera cut = f;
    final int[] left = {4};
    Ptp.Pipe pipe = new Ptp.Pipe() {
      @Override public void write(byte[] d, int n) throws IOException { cut.write(d, n); }
      @Override public int read(byte[] b, int n) throws IOException {
        if (n < Ptp.BLOCK || left[0]-- > 0) return cut.read(b, n);
        throw new IOException("rút cáp");
      }
      @Override public int packetSize() { return 512; }
      @Override public void reset() {}
    };
    try {
      new Camera.Sony(new Ptp(pipe, new Log()) , g, new Log(), FAST).take(0xffffc001, info("C.JPG", 3000000));
      throw new AssertionError("phải báo lỗi");
    } catch (IOException e) {
      is("không giữ ảnh dở", g.store.all().size() + " " + g.temp.exists(), "0 false");
    }

    f = new FakeCamera(false);
    g = new Got(dir());
    c = open(f, g);
    is("Lumix có thẻ", f.target + c.hint, "2");
    f.shoot(jpg("P1.JPG", 70000));
    drain(c);
    c.close();
    is("Lumix trả cài đặt cũ", f.target + " " + g.names + f.errors, "0 [P1.JPG][]");

    f = new FakeCamera(false);
    f.card = false;
    c = open(f, new Got(dir()));
    is("Lumix không thẻ", f.target + " " + c.hint.contains("không lưu vào thẻ"), "1 true");

    // Hàng đợi không có gì thì tìm trên thẻ, không lấy ảnh cũ.
    f = new FakeCamera(false);
    f.noQueue = true;
    f.shoot(jpg("CU.JPG", 900));
    g = new Got(dir());
    c = open(f, g);
    f.shoot(jpg("MOI.JPG", 1200));
    c.event();
    Thread.sleep(4100);
    c.poll();
    is("Lumix lấy trên thẻ", g.names, "[MOI.JPG]");

    for (boolean sony : new boolean[] {true, false}) {
      f = new FakeCamera(sony);
      f.mode = false;
      try {
        open(f, new Got(dir()));
        throw new AssertionError("phải báo sai chế độ");
      } catch (Camera.Stop e) {
        is("sai chế độ", e.getMessage().contains(sony ? "Remote Shooting" : "PC(Tether)"), true);
      }
    }
  }

  static Camera.Info info(String name, long size) {
    Camera.Info i = new Camera.Info();
    i.name = name;
    i.size = size;
    i.format = 0x3801;
    return i;
  }

  static void upload(String base, String password) throws Exception {
    String token = new Api(base, null).post("login", new JSONObject().put("name", "admin").put("password", password)).getString("token");
    final Api api = new Api(base, token);
    String event = api.post("event", new JSONObject().put("action", "create").put("title", "Thử app")).getString("id");
    File d = dir();
    Store store = new Store(d);
    for (int i = 0; i < 5; i++) {
      File t = store.temp(event);
      Files.write(t.toPath(), bytes(i == 0 ? 9000000 : 1000 + i));
      store.keep(t, "Ảnh số " + i + ".JPG");
    }
    File broken = store.temp(event);
    Files.write(broken.toPath(), new byte[] {1, 2, 3});
    store.keep(broken, "hong.JPG");
    final List<String> sent = Collections.synchronizedList(new ArrayList<String>());
    final boolean[] login = {false};
    Uploader.Shrinker shrink = new Uploader.Shrinker() {
      @Override public byte[] shrink(File f, int side, int q) {
        if (f.length() < 10) throw new IllegalArgumentException();
        return bytes(side);
      }
      @Override public long takenAt(File f) { return 0; }
    };
    Uploader.Watch watch = new Uploader.Watch() {
      @Override public void sent(Store.Shot s, String id, byte[] thumb) { sent.add(s.name); }
      @Override public void changed(String t, boolean out) { login[0] = out; }
    };
    // Phiên hết hạn: giữ ảnh, đăng nhập lại thì lên tiếp.
    Uploader up = new Uploader(store, new Api(base, "sai-sai-sai-sai-sai-sai-sai"), shrink, watch, new Log());
    up.start();
    Thread.sleep(800);
    is("hết phiên thì chờ", login[0] + " " + sent.size() + " " + store.all().size(), "true 0 6");
    up.wake(api);
    for (int i = 0; i < 100 && up.pending(); i++) Thread.sleep(100);
    up.stop();
    is("đã lên", sent.size(), 5);
    is("ảnh hỏng được giữ lại", store.all().get(0).name + " " + up.bad().values(), "hong.JPG [Không đọc được ảnh này.]");
    JSONObject r = api.post("shots", new JSONObject().put("event", event));
    is("trong album", r.getInt("total"), 5);

    // Mất mạng: giữ nguyên ảnh.
    File t = store.temp(event);
    Files.write(t.toPath(), bytes(2000));
    store.keep(t, "mat-mang.JPG");
    up = new Uploader(store, new Api("http://127.0.0.1:9", token), shrink, watch, new Log());
    up.start();
    Thread.sleep(800);
    is("mất mạng vẫn chờ", up.pending() + " " + store.all().size(), "true 2");
    up.stop();
  }

  public static void main(String[] a) throws Exception {
    try {
      camera();
      upload(a[0], a[1]);
      System.out.println("Đạt " + passed + " phép thử");
      System.exit(0);
    } catch (Throwable e) {
      e.printStackTrace();
      System.exit(1);
    }
  }
}
