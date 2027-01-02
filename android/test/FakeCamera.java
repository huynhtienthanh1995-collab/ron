package vn.ron.mayanh;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Máy ảnh giả lập ở mức gói USB, cùng cách trả lời với tests/fake-camera.mjs. */
final class FakeCamera implements Ptp.Pipe {
  static final class Shot {
    final String name;
    final int format;
    final byte[] data;
    int handle;
    Shot(String name, int format, byte[] data) {
      this.name = name;
      this.format = format;
      this.data = data;
    }
  }

  final boolean sony;
  /** Canon hoặc Leica: ảnh chỉ nằm trên thẻ. */
  int vendor;
  String name;
  int remote = -1, busy, early;
  boolean silent;
  private final Out news = new Out();
  boolean mode = true, card = true, noQueue, odd, dead;
  /** Như S5IIX và S1II thật: có thẻ mà báo không có. stuck: máy không cho đổi nơi lưu. */
  boolean blind, stuck;
  int target;
  final ArrayDeque<Shot> queue = new ArrayDeque<Shot>();
  final List<Shot> cards = new ArrayList<Shot>();
  final List<String> errors = new ArrayList<String>();
  private final ArrayDeque<byte[]> out = new ArrayDeque<byte[]>();
  private int phase, code, id;
  private int[] params;

  FakeCamera(boolean sony) {
    this.sony = sony;
    target = sony ? 16 : 0;
    vendor = sony ? Camera.SONY : Camera.LUMIX;
    name = sony ? "ILCE-7M4" : "DC-S5M2X";
  }

  static FakeCamera other(int vendor, String name) {
    FakeCamera f = new FakeCamera(false);
    f.vendor = vendor;
    f.name = name;
    f.noQueue = true;
    // Lần đầu Canon gửi cài đặt.
    f.news.n(4, 16).n(4, 0xc189).n(4, 0xd101).n(4, 0);
    return f;
  }

  synchronized void shoot(Shot... all) {
    for (Shot s : all) {
      if (target != (sony ? 16 : 0) && !noQueue) queue.add(s);
      if (!sony && card) {
        s.handle = 0x51000001 + cards.size();
        cards.add(s);
        if (vendor == Camera.CANON) {
          news.n(4, 44).n(4, 0xc181).n(4, s.handle);
          for (int i = 0; i < 32; i++) news.n(1, 0);
        }
      }
    }
  }

  /** Canon đang đặt chỉ gửi ra ngoài: ảnh không ghi thẻ. */
  synchronized void direct(Shot s) {
    s.handle = 0x77;
    queue.add(s);
    byte[] n = (s.name + "\0\0\0\0").getBytes(java.nio.charset.StandardCharsets.US_ASCII);
    news.n(4, 28 + n.length).n(4, 0xc186).n(4, s.handle).n(4, s.format).n(4, 0).n(4, s.data.length).n(4, 0);
    news.write(n, 0, n.length);
  }

  void stale() { box(3, 0x2001, 77, new byte[0]); }

  @Override public int packetSize() { return 512; }
  @Override public void reset() { out.clear(); }

  @Override public synchronized int read(byte[] into, int n) throws IOException {
    if (dead) throw new IOException("rút cáp");
    if (n % 512 != 0) errors.add("đọc không tròn gói " + n);
    byte[] b = out.poll();
    if (b == null) throw new IOException("máy không trả lời");
    int use = Math.min(n, b.length);
    System.arraycopy(b, 0, into, 0, use);
    if (use < b.length) out.addFirst(Arrays.copyOfRange(b, use, b.length));
    return use;
  }

  @Override public synchronized void write(byte[] b, int n) throws IOException {
    if (dead) throw new IOException("rút cáp");
    if (n == 0) return;
    if (Ptp.u32(b, 0) != n) errors.add("sai độ dài gói");
    byte[] data = null;
    if (Ptp.u16(b, 4) == 1) {
      code = Ptp.u16(b, 6);
      id = (int) Ptp.u32(b, 8);
      params = new int[(n - 12) / 4];
      for (int i = 0; i < params.length; i++) params[i] = (int) Ptp.u32(b, 12 + i * 4);
      if (code == 0x9205 || code == 0x940b) return;
    } else data = Arrays.copyOfRange(b, 12, n);
    Out o = new Out();
    int r = answer(o, data);
    if (o.used) box(2, code, id, o.toByteArray());
    box(3, r, id, new byte[0]);
  }

  private void box(int type, int c, int txn, byte[] body) {
    byte[] b = new byte[12 + body.length];
    Ptp.put32(b, 0, b.length);
    b[4] = (byte) type;
    b[6] = (byte) c;
    b[7] = (byte) (c >> 8);
    Ptp.put32(b, 8, txn);
    System.arraycopy(body, 0, b, 12, body.length);
    out.add(b);
    if (b.length % 512 == 0) out.add(new byte[0]);
  }

  private static final class Out extends ByteArrayOutputStream {
    boolean used;
    Out n(int bytes, long v) {
      used = true;
      for (int i = 0; i < bytes; i++) write((int) (v >> (8 * i)));
      return this;
    }
    Out s(String s) {
      n(1, s.length() + 1);
      for (char c : (s + "\0").toCharArray()) n(2, c);
      return this;
    }
    Out list(int... all) {
      n(4, all.length);
      for (int x : all) n(2, x);
      return this;
    }
    Out prop(int code, int type, int size, long value) { return n(2, code).n(2, type).n(1, 1).n(1, 1).n(size, 0).n(size, value); }
  }

  private int answer(Out o, byte[] data) {
    final int ok = 0x2001;
    if (code == 0x1001) {
      o.n(2, 100).n(4, 6).n(2, 100).s("ext").n(2, 0);
      if (mode && sony) o.list(0x1001, 0x9201, 0x9209);
      else if (vendor == Camera.CANON) o.list(0x1001, 0x9114, 0x911d);
      else if (vendor == Camera.LEICA) o.list(0x1001, 0x9005);
      else o.list(0x1001);
      o.list().list().list().list().s(sony ? "Sony Corporation" : "Panasonic").s(name);
      return ok;
    }
    if (code == 0x1002) {
      phase = 1;
      return ok;
    }
    if (phase == 0) errors.add("chưa mở phiên");
    if (code == 0x1008 || code == 0x1009) {
      int shot = sony ? 0xffffc001 : 0x12345678;
      Shot f = params[0] == shot ? queue.peek() : null;
      for (Shot x : cards) if (x.handle == params[0]) f = x;
      if (f != null && early > 0) {
        early--;
        f = new Shot(f.name, f.format, new byte[0]);
      }
      if (f == null) {
        if (sony) errors.add("hỏi ảnh khi máy chưa có ảnh: máy thật sẽ treo");
        return 0x2009;
      }
      if (code == 0x1008) {
        o.n(4, 1).n(2, f.format).n(2, 0).n(4, f.data.length);
        for (int i = 0; i < 40; i++) o.n(1, 0);
        o.s(f.name).s("20261228T101500").n(2, 0);
      } else {
        o.used = true;
        o.write(f.data, 0, f.data.length);
        if (params[0] == shot) queue.poll();
      }
      return ok;
    }
    if (code == 0x1003) {
      id = 0;
      return ok;
    }
    if (vendor == Camera.CANON) {
      if (code == 0x9114) remote = params[0];
      if (code == 0x9114 || code == 0x9115 || code == 0x911d || code == 0x9117) return ok;
      if (code == 0x9104) {
        Shot f = queue.poll();
        o.used = true;
        o.write(f.data, 0, f.data.length);
        return ok;
      }
      if (code == 0x9116) {
        if (remote < 1) errors.add("hỏi ảnh khi chưa vào chế độ điều khiển");
        if (busy-- > 0) return 0x2019;
        byte[] n = news.toByteArray();
        news.reset();
        o.used = true;
        o.write(n, 0, n.length);
        o.n(4, 8).n(4, 0);
        return ok;
      }
    }
    if (vendor == Camera.LEICA && (code == 0x9005 || code == 0x9006)) return ok;
    if (sony) {
      if (code == 0x9201) {
        if (params[0] != phase) errors.add("sai thứ tự kết nối");
        phase++;
        o.n(8, 0);
        return ok;
      }
      if (code == 0x9202) {
        o.n(2, 300).list(0xd215).list();
        return params[0] == 300 ? ok : 0x201d;
      }
      if (code == 0x9209) {
        if (phase != 4) errors.add("hỏi thông số khi chưa kết nối xong");
        o.n(4, 5).n(4, 0).n(2, 0xd2f0).n(2, 0xffff).n(2, 256).s("x").s("tên").n(1, 0);
        o.prop(0x5004, 2, 1, 3).n(1, 2).n(2, 3).n(3, 0x030201).n(2, 2).n(2, 0x0201);
        o.prop(0xd20d, 6, 4, 0xffffffffL).n(1, 1).n(4, 0).n(4, 9).n(4, 1);
        if (odd) o.prop(0xd2ff, 0x33, 2, 1).n(1, 0);
        o.prop(0xd222, 4, 2, target).n(1, 2).n(2, 3).n(2, 1).n(2, 16).n(2, 17).n(2, 3).n(2, 1).n(2, 16).n(2, 17);
        o.prop(0xd215, 4, 2, queue.isEmpty() ? 0 : 0x8000 + queue.size()).n(1, 0);
        return ok;
      }
      if (code == 0x9205) {
        if (params[0] == 0xd222) target = data[0];
        return ok;
      }
    } else {
      if (!mode && code >= 0x9000) return 0x2005;
      if (code == 0x1004) {
        o.n(4, 2).n(4, card && !blind ? 0x10001 : 0x10000).n(4, 0x20000);
        return ok;
      }
      if (code == 0x1007) {
        o.n(4, cards.size());
        for (Shot s : cards) o.n(4, s.handle);
        return ok;
      }
      if (code == 0x9102 || code == 0x9103) return ok;
      if (code == 0x940a) {
        o.n(4, 0x08000090).n(4, 4).n(4, 0).n(4, 0x08000091).n(4, 2).n(2, target);
        return ok;
      }
      if (code == 0x940b) {
        if (!stuck) target = data[8];
        return ok;
      }
    }
    errors.add("lệnh lạ " + Ptp.hex(code));
    return 0x2005;
  }
}
