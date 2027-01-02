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
  static Camera open(FakeCamera f, Got g) throws Exception { return Camera.open(f.vendor, new Ptp(f, new Log()), g, new Log(), FAST); }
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
    is("Lumix không thẻ", f.target + " " + c.hint.contains("đã lắp thẻ"), "2 true");

    // Máy thật có ảnh trên thẻ mà báo không có thẻ, và bản app cũ đã để máy ở mức chỉ gửi ra ngoài.
    f = new FakeCamera(false);
    f.blind = true;
    f.shoot(jpg("CU.JPG", 900));
    f.target = 1;
    c = open(f, new Got(dir()));
    is("Lumix báo sai thẻ", f.target + c.hint, "2");
    c.close();
    is("Lumix không bị trả về chỉ gửi ra ngoài", f.target, 2);

    // Máy không cho đổi, chỉ lưu vào thẻ: tự dò thẻ dù máy không báo có ảnh mới.
    f = new FakeCamera(false);
    f.stuck = true;
    g = new Got(dir());
    c = open(f, g);
    f.shoot(jpg("THE.JPG", 1200));
    c.poll();
    Thread.sleep(3100);
    c.poll();
    is("Lumix chỉ lưu thẻ", f.target + " " + g.names, "0 [THE.JPG]");

    // Hàng đợi không có gì thì tìm trên thẻ, không lấy ảnh cũ.
    f = new FakeCamera(false);
    f.noQueue = true;
    f.shoot(jpg("CU.JPG", 900));
    g = new Got(dir());
    c = open(f, g);
    f.shoot(jpg("MOI.JPG", 1200));
    c.event(0xc101, 0);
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

  /** Canon và Leica: người chụp bấm máy, ảnh nằm trên thẻ. */
  static void cards() throws Exception {
    for (String name : new String[] {"Canon EOS 70D", "Canon EOS M50"}) {
      FakeCamera f = FakeCamera.other(Camera.CANON, name);
      f.shoot(jpg("CU.JPG", 900));
      Got g = new Got(dir());
      Camera c = open(f, g);
      is("tên Canon", c.model + " " + f.remote, name + (name.contains("M50") ? " 21" : " 1"));
      drain(c);
      is("không lấy ảnh cũ", g.names, "[]");
      f.busy = 3;
      f.shoot(new FakeCamera.Shot("IMG_1.CR2", 0xb103, bytes(5000)), jpg("IMG_1.JPG", 3000000), new FakeCamera.Shot("100CANON", 0x3001, new byte[0]));
      drain(c);
      is("Canon RAW+JPEG", g.skipped + " " + g.names + f.errors, "[IMG_1.CR2] [IMG_1.JPG][]");
      is("nguyên vẹn", Arrays.equals(Files.readAllBytes(g.store.all().get(0).file.toPath()), bytes(3000000)), true);
      f.direct(jpg("IMG_2.JPG", 1012));
      drain(c);
      is("Canon không ghi thẻ", g.names + " " + f.queue.size(), "[IMG_1.JPG, IMG_2.JPG] 0");
      f.early = 3;
      f.shoot(jpg("IMG_3.JPG", 2000), jpg("IMG_4.JPG", 2001));
      drain(c);
      is("chờ ghi xong thẻ", new java.util.TreeSet<String>(g.names) + c.hint, "[IMG_1.JPG, IMG_2.JPG, IMG_3.JPG, IMG_4.JPG]");
      f.early = 1000;
      f.shoot(jpg("HONG.JPG", 2000));
      drain(c);
      is("bỏ ảnh hỏng, nhắc người chụp", c.hint.contains("thẻ nhớ") + " " + g.names.size(), "true 4");
      c.close();
      is("đóng phiên", c.ptp.run(0x1003).ok() + " " + f.errors, "true []");
    }
    for (int vendor : new int[] {Camera.LEICA, 0x04b0}) {
      FakeCamera f = FakeCamera.other(vendor, vendor == Camera.LEICA ? "LEICA SL3-S" : "NIKON Z 6");
      f.shoot(jpg("CU.JPG", 900));
      Got g = new Got(dir());
      Camera c = open(f, g);
      is("tên máy", c.model, vendor == Camera.LEICA ? "LEICA SL3-S" : "NIKON Z 6");
      drain(c);
      f.shoot(jpg("L1.JPG", 70000));
      c.event(0x4002, f.cards.get(1).handle);
      drain(c);
      is("máy báo ảnh mới", g.names, "[L1.JPG]");
      // Máy không báo thì dò thẻ vẫn thấy, và không lấy lại ảnh đã lấy.
      f.shoot(new FakeCamera.Shot("L2.DNG", 0x3800, bytes(3000)), jpg("L2.JPG", 3000));
      Thread.sleep(4100);
      drain(c);
      is("dò thẻ", g.skipped + " " + g.names + f.errors, "[L2.DNG] [L1.JPG, L2.JPG][]");
      c.close();
      is("đóng phiên kiểu Leica", c.ptp.run(0x1003).ok(), true);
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
    final List<String> late = Collections.synchronizedList(new ArrayList<String>());
    final boolean[] login = {false};
    Uploader.Shrinker shrink = new Uploader.Shrinker() {
      @Override public byte[][] small(File f) {
        if (f.length() < 10) throw new IllegalArgumentException();
        return new byte[][] {bytes(2048), bytes(480)};
      }
      @Override public boolean fit(File f, int side) { throw new IllegalStateException("chưa chọn thu nhỏ"); }
      @Override public long takenAt(File f) { return 0; }
    };
    Uploader.Watch watch = new Uploader.Watch() {
      @Override public void sent(Store.Shot s, String id, byte[] thumb) {
        sent.add(s.name);
        if (!s.file.exists()) late.add(s.name);
      }
      @Override public void trashed(Store.Shot s) { sent.add("rác " + s.name); }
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
    is("hiện trên web trước khi gửi xong ảnh gốc", late, "[]");
    is("ảnh hỏng được giữ lại", store.all().get(0).name + " " + up.bad().values(), "hong.JPG [Không đọc được ảnh này.]");
    JSONObject r = api.post("shots", new JSONObject().put("event", event));
    is("trong album", r.getInt("total"), 5);

    // Ảnh chọn trong điện thoại: chọn lại lần nữa không thành hai ảnh, ảnh đã xoá khỏi album không tự lên lại.
    for (int round = 0; round < 3; round++) {
      if (round == 2) {
        org.json.JSONArray all = api.post("shots", new JSONObject().put("event", event)).getJSONArray("items"), ids = new org.json.JSONArray();
        for (int i = 0; i < all.length(); i++) if (all.getJSONObject(i).getString("name").equals("CHON.JPG")) ids.put(all.getJSONObject(i).getString("id"));
        is("xoá khỏi album", api.post("trash", new JSONObject().put("event", event).put("ids", ids)).getInt("count"), 1);
      }
      File p = store.temp(event, "chon");
      Files.write(p.toPath(), bytes(5000));
      is("vào hàng chờ", store.keep(p, "CHON.JPG", 4000000000000L - 1), true);
      Files.write(p.toPath(), bytes(5000));
      is("trùng trong hàng chờ", store.keep(p, "CHON.JPG", 4000000000000L - 1), false);
      p.delete();
      sent.clear();
      up = new Uploader(store, api, shrink, watch, new Log());
      up.start();
      for (int i = 0; i < 200 && up.pending(); i++) Thread.sleep(50);
      up.stop();
      is("chọn lần " + round, sent + " " + api.post("shots", new JSONObject().put("event", event)).getInt("total"), round == 2 ? "[rác CHON.JPG] 5" : "[CHON.JPG] 6");
      Thread.sleep(100);
    }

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

  static void put(Store s, String name, byte[] b) throws IOException {
    File t = s.temp("sukien");
    Files.write(t.toPath(), b);
    s.keep(t, name);
  }

  static void desk() throws Exception {
    File root = dir();
    Desk d = new Desk(root);
    is("tắt thì gửi thẳng", d.intake(Desk.OFF) == d.out, true);
    is("tự chỉnh", d.intake(Desk.AUTO) == d.auto, true);
    is("từng tấm", d.intake(Desk.EACH) == d.wait, true);

    put(d.wait, "A.JPG", bytes(100));
    is("chờ chỉnh thì chưa lên web", d.out.all().size() + d.auto.all().size(), 0);
    d.send(d.wait.all().get(0), "{\"light\":20,\"skip\":[0.5,0.25]}");
    Store.Shot s = d.auto.all().get(0);
    is("mức riêng", Tune.read(d.tune(s)).light, 20);
    is("người bỏ trang điểm", Arrays.toString(Tune.read(d.tune(s)).skip), "[0.5, 0.25]");
    is("đọc trùng", d.has("sukien", "A.JPG", s.at, 100), true);

    File part = new File(s.file.getParentFile(), "chinh.part");
    Files.write(part.toPath(), bytes(50));
    d.done(s, part);
    is("chỉnh xong thì vào hàng gửi", d.out.all().size() + "/" + d.out.all().get(0).file.length() + "/" + d.auto.all().size(), "1/50/0");
    is("dọn mức riêng", d.tune(s), null);

    // Tắt app ngay khi bản đã chỉnh vừa ghi xong, ảnh cũ chưa kịp xoá.
    put(d.auto, "B.png", bytes(200));
    s = d.auto.all().get(0);
    Files.write(new File(s.file.getParentFile(), "ra-" + s.file.getName()).toPath(), bytes(60));
    d = new Desk(root);
    d.recover();
    is("làm nốt, không chỉnh lần hai", d.auto.all().size() + "/" + d.out.all().size(), "0/2");
    is("bản đã chỉnh là JPG", d.out.all().get(1).name + d.out.all().get(1).file.length(), "B.jpg60");

    // Tắt app khi đang ghi dở: ảnh gốc còn nguyên để chỉnh lại.
    put(d.auto, "C.JPG", bytes(300));
    Files.write(new File(d.auto.all().get(0).file.getParentFile(), "chinh.part").toPath(), bytes(10));
    d.recover();
    is("ghi dở thì chỉnh lại", d.auto.all().size() + "/" + d.auto.all().get(0).file.length(), "1/300");
    d.pass(d.auto.all().get(0));
    is("không chỉnh được thì gửi nguyên", d.auto.all().size() + "/" + d.out.all().get(2).file.length(), "0/300");
  }

  /** Mạng treo: máy chủ nhận kết nối rồi im. Cắt thì lần gọi phải báo lỗi mạng ngay, không đợi hết giờ. */
  static void stuck() throws Exception {
    final java.net.ServerSocket s = new java.net.ServerSocket(0, 5, java.net.InetAddress.getByName("127.0.0.1"));
    final Throwable[] got = {null};
    Thread t = new Thread() {
      @Override public void run() {
        try {
          new Api("http://127.0.0.1:" + s.getLocalPort(), "x").send("e", "i", "goc.jpg", 0, new byte[4 << 20], 4 << 20);
        } catch (Throwable e) {
          got[0] = e;
        }
      }
    };
    t.start();
    s.accept();
    Thread.sleep(500);
    is("đang treo", t.isAlive() && Api.waiting(300), true);
    is("lần gọi mới thì để yên", Api.cut(60000), 0);
    is("cắt lần gọi treo", Api.cut(0), 1);
    t.join(3000);
    is("báo lỗi mạng ngay", got[0] instanceof IOException, true);
    is("không còn lần gọi nào", Api.waiting(0), false);
    s.close();
  }

  static void retouch(JSONObject win) throws Exception {
    for (int i = 0; i < win.getJSONArray("tone").length(); i++) {
      JSONObject w = win.getJSONArray("tone").getJSONObject(i);
      int[][] mine = Retouch.tables(Tune.read(w.toString()));
      int worst = 0;
      for (int c = 0; c < 3; c++) for (int v = 0; v < 256; v++) worst = Math.max(worst, Math.abs(mine[c][v] - w.getJSONArray("tables").getJSONArray(c).getInt(v)));
      is("sáng và màu như Windows " + w.getInt("light") + "/" + w.getInt("warm"), worst, 0);
    }
    for (int i = 0; i < win.getJSONArray("tint").length(); i++) {
      JSONObject w = win.getJSONArray("tint").getJSONObject(i);
      int shade = Arrays.asList(Tune.SHADES).indexOf(w.getString("shade")), worst = 0;
      int color = (w.getBoolean("blush") ? Tune.BLUSH : Tune.LIP)[shade];
      if (!w.getBoolean("blush")) is("độ đậm son", Tune.DEPTH[shade], w.getDouble("depth"));
      for (int k = 0; k < w.getJSONArray("from").length(); k++) {
        org.json.JSONArray f = w.getJSONArray("from").getJSONArray(k);
        int got = Retouch.tint(0xff000000 | f.getInt(0) << 16 | f.getInt(1) << 8 | f.getInt(2), 0.6f, color, (float) w.getDouble("depth"));
        for (int c = 0; c < 3; c++) worst = Math.max(worst, Math.abs((got >> 16 - 8 * c & 255) - w.getJSONArray("to").getInt(k * 4 + c)));
      }
      is("màu trang điểm như Windows " + w.getString("shade"), worst <= 1, true);
    }

    // Cùng số liệu với tests/makeup.test.ts: hai màu môi, vệt bóng sát răng, răng; đèn thường và đèn vàng.
    for (double[] cast : new double[][] {{1, 1, 1}, {1.12, 1, 0.75}}) {
      int[][] c = {{180, 115, 105}, {200, 140, 130}, {205, 190, 170}};
      int[] v = new int[3];
      for (int i = 0; i < 3; i++) for (int k = 0; k < 3; k++) v[i] = v[i] << 8 | (int) Math.min(255, Math.round(c[i][k] * cast[k]));
      float usual = ((v[0] >> 16 & 255) + 1f) / ((v[0] >> 8 & 255) + 1f);
      is("môi tô đủ", Retouch.lip(v[0], usual), 1f);
      is("vệt bóng vẫn tô", Retouch.lip(v[1], usual) > 0.78f, true);
      is("răng không tô", Retouch.lip(v[2], usual), 0f);
    }
    // Miệng cười mà lưới đặt mép răng lệch: răng ở hàng 80 đến 99 nằm ngoài khoảng miệng 85 đến 95 nhưng vẫn không dính son.
    int[] smile = new int[200 * 200];
    Arrays.fill(smile, 0xffb86a68);
    Arrays.fill(smile, 82 * 200, 98 * 200, 0xffe0d8c8);
    double[] all = {0.05, 0.05, 0.95, 0.05, 0.95, 0.95, 0.05, 0.95};
    Face face = new Face(all, new double[] {0.2, 0.3, 0.8, 0.3, 0.8, 0.6, 0.2, 0.6}, new double[] {0.25, 0.425, 0.75, 0.425, 0.75, 0.475, 0.25, 0.475}, new double[] {0.2, 0.8, 0.8, 0.8});
    for (String warm : new String[] {"0", "100"}) {
      Retouch.Memory plain = new Retouch.Memory(smile.clone(), 200, 200), red = new Retouch.Memory(smile.clone(), 200, 200);
      Retouch.apply(plain, Tune.read("{\"warm\":" + warm + "}"), Collections.singletonList(face));
      Retouch.apply(red, Tune.read("{\"warm\":" + warm + ",\"lips\":100}"), Collections.singletonList(face));
      is("răng giữ màu", red.data[90 * 200 + 100] == plain.data[90 * 200 + 100] && red.data[83 * 200 + 100] == plain.data[83 * 200 + 100], true);
      is("môi đổi màu", red.data[110 * 200 + 100] != plain.data[110 * 200 + 100], true);
    }

    is("khung mặt tính theo điểm ảnh", Arrays.toString(new Face(new double[] {600, 400, 700, 400, 700, 520, 600, 520}, null, null, null).box()), "[600.0, 400.0, 100.0, 120.0]");
    // Cùng một khuôn mặt nằm sát góc hay nằm xa góc ảnh thì phải tô y như nhau: viền son và quầng má tính theo bề ngang mặt.
    int[][] tinted = new int[2][];
    for (int k = 0; k < 2; k++) {
      double[][] part = {{0, 0, 100, 0, 100, 120, 0, 120}, {30, 80, 70, 80, 70, 100, 30, 100}, {35, 88, 65, 88, 65, 92, 35, 92}, {25, 60, 75, 60}};
      for (double[] q : part) for (int i = 0; i < q.length; i++) q[i] = (q[i] + 12 + k * 560) / 800;
      int[] skin = new int[800 * 800], cut = new int[100 * 120];
      Arrays.fill(skin, 0xffcda08c);
      Retouch.apply(new Retouch.Memory(skin, 800, 800), Tune.read("{\"lips\":100,\"blush\":100}"), Collections.singletonList(new Face(part[0], part[1], part[2], part[3])));
      for (int y = 0; y < 120; y++) System.arraycopy(skin, (y + 12 + k * 560) * 800 + 12 + k * 560, cut, y * 100, 100);
      tinted[k] = cut;
    }
    int off = 0;
    for (int i = 0; i < tinted[0].length; i++) for (int c = 0; c < 24; c += 8) off = Math.max(off, Math.abs((tinted[0][i] >> c & 255) - (tinted[1][i] >> c & 255)));
    is("chỗ đứng không làm đổi cách tô", off <= 1, true);
    is("môi tô đậm", 0xa0 - (tinted[1][84 * 100 + 50] >> 8 & 255) > 45, true);
    is("khoảng miệng không dính son", 0xa0 - (tinted[1][90 * 100 + 50] >> 8 & 255) <= 3, true);

    // Mịn da: nhiễu trên màu da giảm, nền xanh không đổi.
    int w = 600, h = 400;
    int[] d = new int[w * h];
    Random r = new Random(1);
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
      int n = r.nextInt(17) - 8;
      d[y * w + x] = 0xff000000 | (x < 300 ? (205 + n) << 16 | (160 + n) << 8 | (140 + n) : (40 + n) << 16 | (90 + n) << 8 | (200 + n));
    }
    Retouch.Memory m = new Retouch.Memory(d.clone(), w, h);
    Retouch.apply(m, Tune.read("{\"smooth\":10}"), new ArrayList<Face>());
    double before = 0, after = 0;
    boolean same = true;
    for (int y = 50; y < 350; y++) {
      for (int x = 50; x < 250; x++) {
        before += Math.pow((d[y * w + x] >> 8 & 255) - 160, 2);
        after += Math.pow((m.data[y * w + x] >> 8 & 255) - 160, 2);
      }
      for (int x = 350; x < 600; x++) same &= d[y * w + x] == m.data[y * w + x];
    }
    is("da mịn hơn", after < before / 4, true);
    is("nền giữ nguyên", same, true);
    m = new Retouch.Memory(d.clone(), w, h);
    Retouch.apply(m, new Tune(), new ArrayList<Face>());
    is("mức 0 không đổi gì", Arrays.equals(m.data, d), true);
  }

  public static void main(String[] a) throws Exception {
    try {
      camera();
      cards();
      desk();
      stuck();
      retouch(new JSONObject(new String(Files.readAllBytes(new File(a[2]).toPath()), "UTF-8")));
      upload(a[0], a[1]);
      System.out.println("Đạt " + passed + " phép thử");
      System.exit(0);
    } catch (Throwable e) {
      e.printStackTrace();
      System.exit(1);
    }
  }
}
