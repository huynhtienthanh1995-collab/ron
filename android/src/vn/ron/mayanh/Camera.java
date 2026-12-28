package vn.ron.mayanh;

import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Nghe máy ảnh báo có ảnh mới rồi kéo ảnh JPEG về. Người chụp bấm máy như thường; app không chụp hộ, không xoá gì trên thẻ.
 * Mã lệnh theo thư viện mở libgphoto2 (camlibs/ptp2), cùng cách với native/lumix-helper và server/camera-client.mjs.
 */
abstract class Camera {
  static final int SONY = 0x054c, LUMIX = 0x04da, CANON = 0x04a9, LEICA = 0x1a98;
  static final int JPEG = 0x3801, FOLDER = 0x3001;

  /** Người dùng phải làm gì đó trên máy ảnh, thử lại ngay cũng vậy. */
  static final class Stop extends IOException {
    Stop(String s) { super(s); }
  }

  /** Máy ảnh trả lời nhưng chưa đưa đủ ảnh, ví dụ còn đang ghi thẻ. Cáp vẫn nối nên thử lại được ngay. */
  static final class Short extends IOException {
    Short(String s) { super(s); }
  }

  /** Nơi nhận ảnh. `save` chỉ được gọi khi ảnh đã về đủ. */
  interface Shots {
    OutputStream begin(String name) throws IOException;
    void save(String name, long size) throws IOException;
    void cancel();
    void skipped(String name);
  }

  interface Clock { void sleep(long ms) throws InterruptedException; }

  final Ptp ptp;
  final Shots shots;
  final Log log;
  final Clock clock;
  /** Lời nhắc cho người chụp, trống khi mọi thứ ổn. */
  String hint = "";
  String model = "";
  private final Set<String> taken = new HashSet<String>();

  Camera(Ptp ptp, Shots shots, Log log, Clock clock) {
    this.ptp = ptp;
    this.shots = shots;
    this.log = log;
    this.clock = clock;
  }

  /** Lấy một ảnh nếu có. Trả về true thì hỏi tiếp ngay. */
  abstract boolean poll() throws IOException, InterruptedException;
  abstract void start(List<Integer> ops) throws IOException, InterruptedException;
  /** Máy ảnh báo một sự kiện, gọi từ luồng khác. `param` là số của ảnh khi mã là 0x4002. */
  void event(int code, int param) {}
  void close() throws IOException, InterruptedException {}
  abstract long pause();

  static Camera open(int vendor, Ptp ptp, Shots shots, Log log, Clock clock) throws IOException, InterruptedException {
    Ptp.Reply r;
    try {
      r = ptp.run(0x1001);
    } catch (IOException e) {
      // Máy còn dở việc của lần trước: đặt lại đường truyền rồi thử thêm một lần.
      log.add("đặt lại đường truyền: " + e.getMessage());
      ptp.fresh();
      r = ptp.run(0x1001);
    }
    if (!r.ok()) throw new IOException("Không đọc được tên máy ảnh.");
    List<Integer> ops = new ArrayList<Integer>();
    String model = "";
    try {
      int at = textEnd(r.data, 8) + 2;
      int n = (int) Ptp.u32(r.data, at);
      for (int i = 0; i < n; i++) ops.add(Ptp.u16(r.data, at + 4 + i * 2));
      at += 4 + n * 2;
      for (int i = 0; i < 4; i++) at += 4 + (int) Ptp.u32(r.data, at) * 2;
      model = text(r.data, textEnd(r.data, at));
    } catch (IndexOutOfBoundsException e) {
      log.add("thông tin máy ghi lạ");
    }
    log.add("máy " + model + " hãng " + Ptp.hex(vendor));
    Ptp.Reply s = ptp.run(0x1002, 1);
    if (!s.ok() && s.code != 0x201e) throw new IOException("Máy ảnh không mở phiên (" + Ptp.hex(s.code) + ").");
    Camera c;
    String maker = "";
    if (vendor == SONY) {
      c = new Sony(ptp, shots, log, clock);
      maker = "Sony ";
    } else if (vendor == LUMIX) {
      c = new Lumix(ptp, shots, log, clock);
      maker = "Lumix ";
    } else if (vendor == CANON && ops.contains(0x9114)) {
      c = new Canon(ptp, shots, log, clock, model);
      maker = "Canon ";
    } else {
      c = new Card(ptp, shots, log, clock);
      if (vendor == LEICA) maker = "Leica ";
    }
    c.model = model.toLowerCase(java.util.Locale.ROOT).startsWith(maker.trim().toLowerCase(java.util.Locale.ROOT)) ? model : maker + model;
    c.start(ops);
    return c;
  }

  static String text(byte[] b, int at) {
    if (at >= b.length) return "";
    int n = Ptp.u8(b, at);
    StringBuilder s = new StringBuilder();
    for (int i = 0; i < n && at + 3 + i * 2 <= b.length; i++) {
      char c = (char) Ptp.u16(b, at + 1 + i * 2);
      if (c != 0) s.append(c);
    }
    return s.toString();
  }

  private static int textEnd(byte[] b, int at) { return at + 1 + Ptp.u8(b, at) * 2; }

  static final class Info {
    int code, format;
    long size;
    String name = "";
  }

  Info info(int handle) throws IOException {
    Ptp.Reply r = ptp.run(0x1008, handle);
    Info f = new Info();
    f.code = r.code;
    if (!r.ok()) return f;
    if (r.data.length < 12) {
      f.code = 0;
      return f;
    }
    f.format = Ptp.u16(r.data, 4);
    f.size = Ptp.u32(r.data, 8);
    if (r.data.length > 52) f.name = text(r.data, 52);
    return f;
  }

  /** Lấy một file. File không phải JPEG cũng phải đọc hết thì ảnh sau mới hiện ra. */
  void take(int handle, Info f) throws IOException { take(0x1009, handle, f); }

  void take(int code, int handle, Info f) throws IOException {
    boolean jpeg = f.format == JPEG || f.name.toLowerCase(java.util.Locale.ROOT).matches(".*\\.jpe?g");
    String name = f.name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
    if (name.isEmpty()) name = "anh-" + System.currentTimeMillis();
    if (jpeg && !name.toLowerCase(java.util.Locale.ROOT).matches(".*\\.jpe?g")) name = name.replaceAll("\\.\\w+$", "") + ".jpg";
    final OutputStream file = jpeg ? shots.begin(name) : null;
    OutputStream sink = file != null ? file : new OutputStream() {
      @Override public void write(int b) {}
      @Override public void write(byte[] b, int off, int len) {}
    };
    long from = System.currentTimeMillis();
    boolean done = false;
    try {
      Ptp.Reply r = ptp.fetch(code, sink, handle);
      if (file != null) file.close();
      log.add("lấy " + name + " loại " + Ptp.hex(f.format) + " " + Ptp.hex(r.code) + ", " + r.size + "/" + f.size + " byte, " + (System.currentTimeMillis() - from) + " ms");
      if (!r.ok() || r.size < 4 || r.size < f.size) throw new Short("Không lấy đủ ảnh " + name + " từ máy ảnh.");
      if (file == null) shots.skipped(name);
      // Lumix có thể đưa cùng một ảnh qua cả thẻ lẫn hàng đợi.
      else if (f.name.isEmpty() || taken.add(name + r.size)) {
        shots.save(name, r.size);
        done = true;
      }
    } finally {
      if (file != null && !done) {
        try {
          file.close();
        } catch (IOException e) {
          log.add("đóng file: " + e.getMessage());
        }
        shots.cancel();
      }
    }
  }

  /** Số của mọi file trên thẻ, null khi máy không cho xem. */
  Set<Integer> handles() throws IOException {
    Ptp.Reply r = ptp.run(0x1007, 0xffffffff, 0, 0);
    if (!r.ok() || r.data.length < 4) return null;
    Set<Integer> all = new java.util.TreeSet<Integer>();
    for (int i = 0; i < Ptp.u32(r.data, 0) && 8 + i * 4 <= r.data.length; i++) all.add((int) Ptp.u32(r.data, 4 + i * 4));
    return all;
  }

  Ptp.Reply patient(int code, byte[] data, int... params) throws IOException, InterruptedException {
    for (int i = 0; ; i++) {
      Ptp.Reply r = data == null ? ptp.run(code, params) : ptp.send(code, data, params);
      if (r.code != Ptp.BUSY || i >= 20) return r;
      clock.sleep(150);
    }
  }

  // ---------- Sony ----------
  static final class Sony extends Camera {
    /** Ảnh vừa chụp nằm trong bộ nhớ máy ở số này. Hỏi khi máy chưa báo có ảnh thì máy treo. */
    private static final int SHOT = 0xffffc001;
    private static final int COUNT = 0xd215, DEST = 0xd222;
    private int last = -1;

    Sony(Ptp p, Shots s, Log l, Clock c) { super(p, s, l, c); }

    @Override long pause() { return 300; }

    private void need(int code, int... params) throws IOException, InterruptedException {
      Ptp.Reply r = patient(code, null, params);
      log.add("sony " + Ptp.hex(code) + " " + params[0] + " " + Ptp.hex(r.code));
      if (!r.ok()) throw new IOException("Máy Sony không cho kết nối (" + Ptp.hex(r.code) + ").");
    }

    @Override void start(List<Integer> ops) throws IOException, InterruptedException {
      if (!ops.contains(0x9201)) throw new Stop("Máy Sony chưa ở chế độ điều khiển từ xa. Khi cắm cáp, chọn Remote Shooting (hoặc PC Remote) trên màn hình máy ảnh.");
      need(0x9201, 1, 0, 0);
      need(0x9201, 2, 0, 0);
      // 300 là bản giao tiếp của máy từ 2020 (A7 IV), 200 là của máy cũ hơn.
      boolean ready = false;
      for (int i = 0; i < 6 && !ready; i++) {
        Ptp.Reply r = i < 4 ? patient(0x9202, null, 300, 1) : patient(0x9202, null, 200);
        log.add("sony bản " + (i < 4 ? 300 : 200) + " " + Ptp.hex(r.code) + " " + r.data.length);
        ready = r.ok() && r.data.length > 2;
        if (!ready) clock.sleep(200);
      }
      if (!ready) throw new IOException("Máy Sony không cho kết nối.");
      need(0x9201, 3, 0, 0);
      Map<Integer, Integer> p = props();
      log.add("nơi lưu " + p.get(DEST) + ", ảnh chờ " + p.get(COUNT));
      // 16: chỉ thẻ, ảnh không gửi ra. 17: cả thẻ và điện thoại. 1: chỉ điện thoại.
      if (is(p, 16)) {
        Ptp.Reply r = ptp.send(0x9205, new byte[] {17, 0}, DEST);
        for (int i = 0; i < 10 && is(p, 16); i++) {
          clock.sleep(200);
          p = props();
        }
        log.add("đổi nơi lưu " + Ptp.hex(r.code) + ", máy báo " + p.get(DEST));
      }
      if (is(p, 16)) hint = "Máy đang chỉ lưu vào thẻ nên ảnh không gửi ra. Trên máy chọn Still Img. Save Dest. là Dest.+Camera.";
      if (is(p, 1)) hint = "Máy đang không lưu ảnh vào thẻ nhớ. Nên chọn Still Img. Save Dest. là Dest.+Camera để có bản dự phòng.";
    }

    private static boolean is(Map<Integer, Integer> p, int v) { return p.get(DEST) != null && p.get(DEST) == v; }

    private Map<Integer, Integer> props() throws IOException, InterruptedException {
      Ptp.Reply r = patient(0x9209, null);
      if (!r.ok()) throw new IOException("Không đọc được trạng thái máy Sony (" + Ptp.hex(r.code) + ").");
      return parse(r.data);
    }

    private static int width(int type) {
      switch (type & 0xff) {
        case 1: case 2: return 1;
        case 3: case 4: return 2;
        case 5: case 6: return 4;
        case 7: case 8: return 8;
        case 9: case 10: return 16;
        default: throw new IllegalArgumentException("loại lạ " + type);
      }
    }

    private static int skip(byte[] b, int at, int type) {
      if (type == 0xffff) return at + 1 + Ptp.u8(b, at) * 2;
      if ((type & 0x4000) != 0) return Math.toIntExact(at + 4 + Ptp.u32(b, at) * width(type));
      return at + width(type);
    }

    /** Đọc hai mã cần dùng từ bảng thông số. Đời máy mới ghi thêm danh sách giá trị thứ hai. */
    static Map<Integer, Integer> parse(byte[] b) {
      Map<Integer, Integer> out = new HashMap<Integer, Integer>();
      try {
        for (int at = 8; at + 6 < b.length; ) {
          int code = Ptp.u16(b, at), type = Ptp.u16(b, at + 2);
          at = skip(b, at + 6, type);
          if (code == COUNT || code == DEST) out.put(code, Ptp.u16(b, at));
          at = skip(b, at, type);
          int form = Ptp.u8(b, at++);
          if (form == 1) for (int i = 0; i < 3; i++) at = skip(b, at, type);
          if (form == 2) {
            for (int round = 0; round < 2 && at + 2 <= b.length && (round == 0 || Ptp.u16(b, at) < 0x200); round++) {
              int n = Ptp.u16(b, at);
              at += 2;
              for (int i = 0; i < n; i++) at = skip(b, at, type);
            }
          }
        }
      } catch (RuntimeException e) {
        // Bảng có kiểu dữ liệu chưa biết: tìm thẳng hai mã (số nguyên 16 bit), để ảnh vẫn về.
        for (int i = 8; i + 10 <= b.length; i++) {
          int code = Ptp.u16(b, i);
          if ((code == COUNT || code == DEST) && !out.containsKey(code) && Ptp.u16(b, i + 2) == 4) out.put(code, Ptp.u16(b, i + 8));
        }
      }
      return out;
    }

    @Override boolean poll() throws IOException, InterruptedException {
      Integer n = props().get(COUNT);
      int now = n == null ? -2 : n;
      if (now != last) log.add("ảnh chờ " + (n == null ? "không rõ" : Ptp.hex(n)));
      last = now;
      if (n == null || (n & 0x8000) == 0) return false;
      Info f = info(SHOT);
      if (f.code != Ptp.OK) {
        log.add("thông tin ảnh " + Ptp.hex(f.code));
        return false;
      }
      take(SHOT, f);
      return true;
    }
  }

  // ---------- Panasonic Lumix ----------
  static final class Lumix extends Camera {
    /** Hàng đợi ảnh: lấy xong file đầu, kể cả RAW, thì file sau mới hiện ra. */
    private static final int SHOT = 0x12345678;
    private static final int GROUP = 0x08000090, TARGET = 0x08000091, SESSION = 0x00010001;
    private boolean session, queue;
    private int old = -1, now = -1, last;
    private Set<Integer> seen;
    private volatile long scanAt;

    Lumix(Ptp p, Shots s, Log l, Clock c) { super(p, s, l, c); }

    @Override long pause() { return 700; }

    private int target() throws IOException, InterruptedException {
      Ptp.Reply r = patient(0x940a, null, GROUP);
      if (r.code == Ptp.NOT_SUPPORTED) throw new Stop("Máy Lumix chưa ở chế độ PC(Tether). Chọn USB là PC(Tether) trên máy ảnh rồi rút cáp cắm lại.");
      for (long at = 0; r.ok() && at + 10 <= r.data.length; at += 8 + Ptp.u32(r.data, (int) at + 4)) if (Ptp.u32(r.data, (int) at) == TARGET) return Ptp.u16(r.data, (int) at + 8);
      return -1;
    }

    private Ptp.Reply target(int value) throws IOException, InterruptedException {
      byte[] d = new byte[10];
      Ptp.put32(d, 0, TARGET);
      Ptp.put32(d, 4, 2);
      d[8] = (byte) value;
      return patient(0x940b, d, 0);
    }

    @Override void start(List<Integer> ops) throws IOException, InterruptedException {
      session = ptp.run(0x9102, SESSION).ok();
      old = now = target();
      Ptp.Reply st = ptp.run(0x1004);
      boolean card = !st.ok();
      for (int at = 4; at + 4 <= st.data.length; at += 4) card |= (Ptp.u32(st.data, at) & 0xffff) != 0;
      // S1II và S5IIX thật báo không có thẻ dù trên thẻ có ảnh.
      seen = handles();
      card |= seen != null && !seen.isEmpty();
      // 0: chỉ thẻ, 1: chỉ điện thoại, 2: cả hai. Không bao giờ tự chọn 1, vì khi đó RAW và ảnh gốc không được ghi vào thẻ.
      if (now != 2) {
        Ptp.Reply r = target(2);
        now = target();
        log.add("đổi nơi lưu 2 " + Ptp.hex(r.code) + ", máy báo " + now);
      }
      log.add("lumix phiên " + session + ", nơi lưu " + old + " > " + now + ", thẻ " + card + ", ảnh có sẵn " + (seen == null ? "không rõ" : seen.size()));
      if (now == 1) hint = "Máy ảnh đang đặt chỉ gửi ảnh ra ngoài, KHÔNG lưu vào thẻ nhớ. Hãy đổi nơi lưu trên máy ảnh trước khi chụp.";
      else if (!card) hint = "Chưa thấy ảnh nào trên thẻ. Kiểm tra máy ảnh đã lắp thẻ nhớ.";
    }

    @Override void event(int code, int param) {
      // Hàng đợi chưa từng có ảnh thì tìm thêm trên thẻ, sau khi đã chờ hàng đợi một lúc.
      if (!queue && scanAt == 0) scanAt = System.currentTimeMillis() + 4000;
    }

    @Override boolean poll() throws IOException {
      Info f = info(SHOT);
      if (f.code != last) log.add("hàng đợi " + Ptp.hex(f.code));
      last = f.code;
      if (f.code == Ptp.OK) {
        queue = true;
        take(SHOT, f);
        return true;
      }
      // Máy chỉ chịu lưu vào thẻ thì hàng đợi luôn trống: tự dò thẻ, không chờ máy báo.
      if (now == 0 && scanAt == 0) scanAt = System.currentTimeMillis() + 3000;
      if (queue || seen == null || scanAt == 0 || System.currentTimeMillis() < scanAt) return false;
      scanAt = 0;
      Set<Integer> all = handles();
      if (all == null) return false;
      for (int h : all) {
        if (seen.contains(h)) continue;
        Info x = info(h);
        if (x.code != Ptp.OK) continue;
        if (x.format == JPEG) take(h, x);
        else if (x.format != FOLDER) shots.skipped(x.name);
        // Chỉ ghi nhớ khi đã lấy xong, để rớt giữa chừng thì lần dò sau lấy lại.
        seen.add(h);
      }
      return false;
    }

    @Override void close() throws IOException, InterruptedException {
      // Không trả về 1: bản app cũ từng tự đặt 1 nên ảnh chụp sau đó sẽ không vào thẻ.
      if (old >= 0 && old != 1 && old != now) target(old);
      if (session) ptp.run(0x9103, SESSION);
    }
  }

  /** Ảnh mới trên thẻ đang chờ lấy. Máy có thể báo trước khi ghi xong nên mỗi ảnh được thử vài lần. */
  abstract static class FromCard extends Camera {
    private static final int TRIES = 12;
    private final Map<Integer, Integer> waiting = new java.util.LinkedHashMap<Integer, Integer>();

    FromCard(Ptp p, Shots s, Log l, Clock c) { super(p, s, l, c); }

    final void found(int handle) { if (!waiting.containsKey(handle)) waiting.put(handle, 0); }

    /** Lấy ảnh chờ đầu tiên. */
    final boolean next() throws IOException, InterruptedException {
      if (waiting.isEmpty()) return false;
      int h = waiting.keySet().iterator().next();
      Info f = info(h);
      try {
        if (f.code != Ptp.OK) throw new Short("Không đọc được thông tin ảnh (" + Ptp.hex(f.code) + ").");
        if (f.format != FOLDER) {
          boolean jpeg = f.format == JPEG || f.name.toLowerCase(java.util.Locale.ROOT).matches(".*\\.jpe?g");
          if (!jpeg) shots.skipped(f.name);
          else if (f.size < 4) throw new Short("Ảnh " + f.name + " chưa ghi xong.");
          else take(h, f);
        }
        waiting.remove(h);
      } catch (Short e) {
        int n = waiting.remove(h) + 1;
        log.add("thử lại lần " + n + ": " + e.getMessage());
        // Xếp lại cuối hàng để không chặn ảnh khác.
        if (n < TRIES) waiting.put(h, n);
        else hint = "Có ảnh không lấy được từ máy ảnh. Ảnh đó vẫn nằm trên thẻ nhớ.";
        clock.sleep(400);
      }
      return true;
    }
  }

  // ---------- Canon EOS ----------
  /** Người chụp bấm trên máy, ảnh ghi vào thẻ và máy báo số của ảnh mới qua hàng sự kiện riêng của Canon. */
  static final class Canon extends FromCard {
    private static final int GET_EVENTS = 0x9116, KEEP_ON = 0x911d;
    private final String name;
    private boolean keepOn;
    private long keptAt;

    Canon(Ptp p, Shots s, Log l, Clock c, String name) {
      super(p, s, l, c);
      this.name = name;
    }

    @Override long pause() { return 300; }

    private void need(int code, int value) throws IOException, InterruptedException {
      Ptp.Reply r = patient(code, null, value);
      log.add("canon " + Ptp.hex(code) + " " + value + " " + Ptp.hex(r.code));
      if (!r.ok()) throw new IOException("Máy Canon không cho kết nối (" + Ptp.hex(r.code) + ").");
    }

    @Override void start(List<Integer> ops) throws IOException, InterruptedException {
      // Dòng EOS M dùng chế độ riêng, trừ M6 Mark II.
      need(0x9114, name.contains("EOS M") && !name.contains("M6 Mark II") ? 0x15 : 1);
      need(0x9115, 1);
      keepOn = ops.contains(KEEP_ON);
      // Lần đầu máy gửi toàn bộ cài đặt, không phải ảnh mới.
      for (int i = 0; i < 20; i++) if (patient(GET_EVENTS, null).data.length <= 8) break;
    }

    @Override boolean poll() throws IOException, InterruptedException {
      Ptp.Reply r = patient(GET_EVENTS, null);
      if (!r.ok()) throw new IOException("Máy Canon không báo ảnh mới (" + Ptp.hex(r.code) + ").");
      byte[] b = r.data;
      for (int at = 0; at + 8 <= b.length; ) {
        long size = Ptp.u32(b, at);
        int code = (int) Ptp.u32(b, at + 4);
        if (size < 8 || at + size > b.length) break;
        // Có ảnh trên thẻ: file thường, file lớn, tên dài.
        if ((code == 0xc181 || code == 0xc1a7 || code == 0xc1b6) && size >= 12) found((int) Ptp.u32(b, at + 8));
        // Máy đang đặt gửi thẳng ra ngoài, không ghi thẻ: lấy bằng lệnh riêng rồi báo đã xong.
        if ((code == 0xc186 || code == 0xc1a9) && size > 28) direct(b, at, (int) size);
        at += (int) size;
      }
      if (keepOn && System.currentTimeMillis() - keptAt > 10000) {
        keptAt = System.currentTimeMillis();
        keepOn = ptp.run(KEEP_ON).code != Ptp.NOT_SUPPORTED;
      }
      return next();
    }

    private void direct(byte[] b, int at, int size) throws IOException {
      Info f = new Info();
      f.code = Ptp.OK;
      f.format = Ptp.u16(b, at + 12);
      f.size = Ptp.u32(b, at + 20);
      StringBuilder s = new StringBuilder();
      for (int i = at + 28; i < at + size && b[i] != 0; i++) s.append((char) Ptp.u8(b, i));
      f.name = s.toString();
      int h = (int) Ptp.u32(b, at + 8);
      take(0x9104, h, f);
      ptp.run(0x9117, h);
    }

    @Override void close() throws IOException, InterruptedException {
      // Tắt điều khiển, rồi 1 để màn hình máy ảnh sáng lại, như libgphoto2.
      ptp.run(0x9114, 0);
      ptp.run(0x9114, 1);
      ptp.run(0x9115, 0);
    }
  }

  // ---------- Leica và máy ảnh PTP chuẩn ----------
  /** Nghe máy báo có file mới, và dò lại thẻ vài giây một lần phòng khi máy không báo. */
  static final class Card extends FromCard {
    private static final int LEICA_OPEN = 0x9005, LEICA_CLOSE = 0x9006;
    private static final long EVERY = 4000;
    private final java.util.concurrent.ConcurrentLinkedQueue<Integer> told = new java.util.concurrent.ConcurrentLinkedQueue<Integer>();
    private Set<Integer> seen;
    private boolean session;
    private volatile long scanAt;

    Card(Ptp p, Shots s, Log l, Clock c) { super(p, s, l, c); }

    @Override long pause() { return 500; }

    @Override void start(List<Integer> ops) throws IOException, InterruptedException {
      if (model.toLowerCase(java.util.Locale.ROOT).startsWith("leica") && ops.contains(LEICA_OPEN)) {
        Ptp.Reply r = ptp.run(LEICA_OPEN, 0);
        session = r.ok();
        log.add("leica phiên " + Ptp.hex(r.code));
      }
      seen = handles();
      log.add("ảnh có sẵn " + (seen == null ? "không rõ" : seen.size()));
      if (seen == null) throw new Stop("Máy ảnh không cho đọc thẻ nhớ. Kiểm tra thẻ và chế độ USB là PTP, rồi rút cáp cắm lại.");
      scanAt = System.currentTimeMillis() + EVERY;
    }

    @Override void event(int code, int param) {
      if (code != 0x4002) return;
      if (param != 0) told.add(param);
      else scanAt = 0;
    }

    @Override boolean poll() throws IOException, InterruptedException {
      for (Integer h; (h = told.poll()) != null; ) if (seen.add(h)) found(h);
      if (next()) return true;
      if (System.currentTimeMillis() < scanAt) return false;
      Set<Integer> all = handles();
      scanAt = System.currentTimeMillis() + EVERY;
      if (all == null) return false;
      boolean any = false;
      for (int h : all) if (seen.add(h)) {
        found(h);
        any = true;
      }
      return any;
    }

    @Override void close() throws IOException { if (session) ptp.run(LEICA_CLOSE); }
  }
}
