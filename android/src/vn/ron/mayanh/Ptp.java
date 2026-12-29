package vn.ron.mayanh;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;

/** Đường truyền PTP qua USB: gửi lệnh, nhận dữ liệu và mã trả lời. Không dùng gì của Android để thử được trên máy tính. */
final class Ptp {
  static final int OK = 0x2001, BUSY = 0x2019, NOT_SUPPORTED = 0x2005;
  static final int BLOCK = 512 * 1024;

  /** Hai đầu dây USB. Đọc trả về số byte nhận được (0 là gói trống); lỗi hoặc rút cáp thì ném IOException. */
  interface Pipe {
    void write(byte[] data, int length) throws IOException;
    int read(byte[] into, int length) throws IOException;
    int packetSize();
    void reset() throws IOException;
  }

  static final class Reply {
    int code;
    long size;
    byte[] data = new byte[0];
    boolean ok() { return code == OK; }
  }

  private final Pipe pipe;
  private final Log log;
  private final byte[] block = new byte[BLOCK];
  /** Phần thừa của lần đọc trước, thuộc gói sau. */
  private byte[] rest = new byte[0];
  private int id = 0;
  private boolean closing;

  Ptp(Pipe pipe, Log log) {
    this.pipe = pipe;
    this.log = log;
  }

  void fresh() throws IOException {
    pipe.reset();
    id = 0;
    rest = new byte[0];
  }

  Reply run(int code, int... params) throws IOException { return run(code, params, null, null); }

  Reply send(int code, byte[] data, int... params) throws IOException { return run(code, params, data, null); }

  /** Lấy file: dữ liệu đổ thẳng vào `sink`, không giữ trong bộ nhớ. */
  Reply fetch(int code, OutputStream sink, int... params) throws IOException { return run(code, params, null, sink); }

  private Reply run(int code, int[] params, byte[] data, OutputStream sink) throws IOException {
    closing = code == 0x1003;
    byte[] p = new byte[params.length * 4];
    for (int i = 0; i < params.length; i++) put32(p, i * 4, params[i]);
    put(1, code, p);
    if (data != null) put(2, code, data);
    Reply reply = new Reply();
    for (;;) {
      Head h = box(sink, reply);
      if (h == null) continue;
      if (h.type == 3) {
        reply.code = h.code;
        // Các lệnh trước khi mở phiên và chính lệnh mở phiên (0x1002) mang số 0.
        id = code == 0x1002 || id > 0 ? id + 1 : 0;
        return reply;
      }
    }
  }

  private static final class Head { int type, code; }

  /** Đọc trọn một gói. Gói sót của lần kết nối trước thì đọc bỏ và trả về null. */
  private Head box(OutputStream sink, Reply reply) throws IOException {
    byte[] b = rest;
    rest = new byte[0];
    while (b.length < 12) {
      int n = get(BLOCK);
      byte[] all = new byte[b.length + n];
      System.arraycopy(b, 0, all, 0, b.length);
      System.arraycopy(block, 0, all, b.length, n);
      b = all;
    }
    long total = u32(b, 0);
    boolean open = total == 0xffffffffL;
    if (total < 12) throw new IOException("Máy ảnh trả về gói sai.");
    Head h = new Head();
    h.type = u16(b, 4);
    h.code = u16(b, 6);
    // Leica trả lời lệnh đóng phiên (0x1003) bằng số 0.
    boolean mine = (int) u32(b, 8) == id || (closing && h.type == 3);
    boolean keep = mine && h.type == 2;
    ByteArrayOutputStream mem = keep && sink == null ? new ByteArrayOutputStream() : null;
    OutputStream to = keep ? (sink == null ? mem : sink) : null;
    int first = (int) Math.min(b.length, total);
    if (to != null) to.write(b, 12, first - 12);
    if (b.length > first) rest = java.util.Arrays.copyOfRange(b, first, b.length);
    long have = first;
    int size = pipe.packetSize();
    int last = b.length;
    while (open ? last % size == 0 : have < total) {
      int want = open ? BLOCK : (int) Math.min(BLOCK, (total - have + size - 1) / size * size);
      int n = get(want);
      last = n;
      int use = (int) Math.min(n, total - have);
      if (to != null) to.write(block, 0, use);
      if (n > use) rest = java.util.Arrays.copyOfRange(block, use, n);
      have += use;
    }
    if (!mine) {
      log.add("bỏ gói cũ " + hex(h.code));
      return null;
    }
    if (keep) {
      reply.size = have - 12;
      if (mem != null) reply.data = mem.toByteArray();
    }
    return h;
  }

  private int get(int want) throws IOException {
    for (int zero = 0; zero < 3; zero++) {
      int n = pipe.read(block, want);
      if (n > 0) return n;
    }
    throw new IOException("Máy ảnh trả về gói trống.");
  }

  private void put(int type, int code, byte[] body) throws IOException {
    byte[] b = new byte[12 + body.length];
    put32(b, 0, b.length);
    b[4] = (byte) type;
    b[6] = (byte) code;
    b[7] = (byte) (code >> 8);
    put32(b, 8, id);
    System.arraycopy(body, 0, b, 12, body.length);
    pipe.write(b, b.length);
    if (b.length % pipe.packetSize() == 0) pipe.write(new byte[0], 0);
  }

  static int u8(byte[] b, int at) { return b[at] & 255; }
  static int u16(byte[] b, int at) { return u8(b, at) | u8(b, at + 1) << 8; }
  static long u32(byte[] b, int at) { return u16(b, at) | (long) u16(b, at + 2) << 16; }
  static void put32(byte[] b, int at, int v) { for (int i = 0; i < 4; i++) b[at + i] = (byte) (v >> (8 * i)); }
  static String hex(long v) { return "0x" + Long.toHexString(v); }
}
