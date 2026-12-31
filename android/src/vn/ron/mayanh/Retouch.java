package vn.ron.mayanh;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/**
 * Chỉnh ảnh tại chỗ: sáng và màu, mịn da, rồi trang điểm. Công thức chép từ bản Windows (src/shared/tone.ts, makeup.ts,
 * src/renderer/src/lib/effects.ts, makeup.ts); sửa một bên thì sửa cả các bên kia, kể cả app iPhone.
 * Làm theo từng dải hàng để ảnh 33 triệu điểm không phải nằm hai lần trong bộ nhớ.
 */
final class Retouch {
  /** Ảnh ARGB đọc và ghi được từng vùng. Các luồng làm việc trên các vùng khác nhau. */
  interface Pixels {
    int width();
    int height();
    void get(int[] to, int x, int y, int w, int h);
    void set(int[] from, int x, int y, int w, int h);
  }

  static final class Memory implements Pixels {
    final int[] data;
    private final int w, h;
    Memory(int[] data, int w, int h) {
      this.data = data;
      this.w = w;
      this.h = h;
    }
    @Override public int width() { return w; }
    @Override public int height() { return h; }
    @Override public void get(int[] to, int x, int y, int n, int m) { for (int i = 0; i < m; i++) System.arraycopy(data, (y + i) * w + x, to, i * n, n); }
    @Override public void set(int[] from, int x, int y, int n, int m) { for (int i = 0; i < m; i++) System.arraycopy(from, i * n, data, (y + i) * w + x, n); }
  }

  private static final int THREADS = Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors()));
  private static final ExecutorService POOL = Executors.newFixedThreadPool(THREADS, new java.util.concurrent.ThreadFactory() {
    @Override public Thread newThread(Runnable r) {
      Thread t = new Thread(r, "chinh-anh");
      t.setDaemon(true);
      return t;
    }
  });

  private interface Rows { void run(int from, int to); }

  /** Chia [from, to) thành các dải cao `step` hàng cho nhiều luồng. */
  private static void rows(int from, int to, int step, final Rows job) {
    List<Future<Void>> all = new ArrayList<Future<Void>>();
    for (int y = from; y < to; y += step) {
      final int a = y, b = Math.min(to, y + step);
      all.add(POOL.submit(new Callable<Void>() {
        @Override public Void call() {
          job.run(a, b);
          return null;
        }
      }));
    }
    Throwable bad = null;
    boolean cut = false;
    // Bị ngắt vẫn đợi mọi dải xong, vì chúng đang ghi vào ảnh.
    for (int i = 0; i < all.size(); ) {
      try {
        all.get(i).get();
        i++;
      } catch (ExecutionException e) {
        bad = e.getCause();
        i++;
      } catch (InterruptedException e) {
        cut = true;
      }
    }
    if (cut) Thread.currentThread().interrupt();
    if (bad instanceof OutOfMemoryError) throw (OutOfMemoryError) bad;
    if (bad != null) throw new IllegalStateException(bad);
  }

  static void apply(Pixels p, Tune t, List<Face> faces) {
    if (t.tone() || t.smooth > 0) toneAndSmooth(p, t);
    if (t.makeup()) for (Face f : faces) paint(p, t, f);
  }

  // ---------- Sáng và màu ----------
  private static double toLinear(double v) { return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  private static double toSrgb(double v) { return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; }

  /** Bảng tra 256 mức cho đỏ, xanh lá, xanh dương. */
  static int[][] tables(Tune t) {
    double gain = Math.pow(2, t.light / 100.0 * 1.8), shift = t.warm / 100.0 * 0.6;
    double r = Math.pow(2, shift), b = Math.pow(2, -shift);
    // Chia lại để đổi nhiệt độ màu không làm ảnh sáng lên hay tối đi.
    double norm = 0.2126 * r + 0.7152 + 0.0722 * b;
    double[] k = {r / norm, 1 / norm, b / norm};
    int[][] out = new int[3][256];
    for (int c = 0; c < 3; c++) for (int i = 0; i < 256; i++) {
      double x = toLinear(i / 255.0);
      // Vùng tối nhân đủ gain, càng gần trắng càng ít đổi: da và áo trắng không bị cháy.
      double lit = x * gain / (1 + x * (gain - 1));
      out[c][i] = (int) Math.round(toSrgb(Math.min(1, lit * k[c])) * 255);
    }
    return out;
  }

  // ---------- Mịn da ----------
  private static void toneAndSmooth(final Pixels p, final Tune t) {
    final int w = p.width(), h = p.height();
    final int[][] lut = t.tone() ? tables(t) : null;
    final boolean smooth = t.smooth > 0;
    double sigma = Math.max(2, Math.round(Math.min(w, h) / 220.0 * (0.6 + t.smooth / 10.0)));
    // Bản làm mờ tính trên ảnh thu nhỏ k lần: mắt không phân biệt được mà nhanh hơn nhiều.
    final int k = Math.max(1, (int) (sigma / 3));
    final int sw = (w + k - 1) / k, sh = (h + k - 1) / k;
    final float[][] soft = smooth ? new float[3][sw * sh] : null;
    final int step = Math.max(1, 48 / k) * k;
    rows(0, h, step, new Rows() {
      @Override public void run(int from, int to) {
        int n = to - from;
        int[] b = new int[w * n];
        p.get(b, 0, from, w, n);
        if (lut != null) {
          for (int i = 0; i < b.length; i++) {
            int v = b[i];
            b[i] = v & 0xff000000 | lut[0][v >> 16 & 255] << 16 | lut[1][v >> 8 & 255] << 8 | lut[2][v & 255];
          }
          p.set(b, 0, from, w, n);
        }
        if (!smooth) return;
        for (int y = 0; y < n; y += k) for (int x = 0, at = (from + y) / k * sw; x < w; x += k, at++) {
          int r = 0, g = 0, l = 0, m = 0;
          for (int j = y; j < Math.min(n, y + k); j++) for (int i = x; i < Math.min(w, x + k); i++, m++) {
            int v = b[j * w + i];
            r += v >> 16 & 255;
            g += v >> 8 & 255;
            l += v & 255;
          }
          soft[0][at] = (float) r / m;
          soft[1][at] = (float) g / m;
          soft[2][at] = (float) l / m;
        }
      }
    });
    if (!smooth) return;
    // Lấy trung bình ô k x k cũng làm mờ một chút, nên trừ phần đó ra.
    for (float[] c : soft) blur(c, sw, sh, Math.sqrt(Math.max(0.01, sigma * sigma - (k * k - 1) / 12.0)) / k);
    final double amount = t.smooth / 10.0 * 0.9;
    // Mức trộn theo độ lệch so với bản mờ: đường viền lệch nhiều nên giữ nét.
    final float[] keep = new float[766 * 4];
    for (int i = 0; i < keep.length; i++) keep[i] = (float) (amount * Math.exp(-(i / 4.0) * (i / 4.0) / (3 * 2 * 14 * 14)));
    rows(0, h, 48, new Rows() {
      @Override public void run(int from, int to) {
        int n = to - from;
        int[] b = new int[w * n];
        p.get(b, 0, from, w, n);
        for (int y = 0; y < n; y++) {
          float fy = Math.min(sh - 1, Math.max(0, (from + y + 0.5f) / k - 0.5f));
          int y0 = (int) fy, y1 = Math.min(sh - 1, y0 + 1);
          fy -= y0;
          for (int x = 0, i = y * w; x < w; x++, i++) {
            int v = b[i], r = v >> 16 & 255, g = v >> 8 & 255, l = v & 255;
            // Màu da theo YCbCr, biên mềm.
            float skin = edge(128 - 0.168736f * r - 0.331264f * g + 0.5f * l, 77, 127);
            if (skin <= 0) continue;
            skin *= edge(128 + 0.5f * r - 0.418688f * g - 0.081312f * l, 133, 175);
            if (skin <= 0) continue;
            float fx = Math.min(sw - 1, Math.max(0, (x + 0.5f) / k - 0.5f));
            int x0 = (int) fx, x1 = Math.min(sw - 1, x0 + 1);
            fx -= x0;
            int a = y0 * sw, c = y1 * sw;
            float wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wd = fx * fy;
            float br = soft[0][a + x0] * wa + soft[0][a + x1] * wb + soft[0][c + x0] * wc + soft[0][c + x1] * wd;
            float bg = soft[1][a + x0] * wa + soft[1][a + x1] * wb + soft[1][c + x0] * wc + soft[1][c + x1] * wd;
            float bl = soft[2][a + x0] * wa + soft[2][a + x1] * wb + soft[2][c + x0] * wc + soft[2][c + x1] * wd;
            float m = skin * keep[(int) ((Math.abs(r - br) + Math.abs(g - bg) + Math.abs(l - bl)) * 4)];
            b[i] = v & 0xff000000 | (int) (r + (br - r) * m + 0.5f) << 16 | (int) (g + (bg - g) * m + 0.5f) << 8 | (int) (l + (bl - l) * m + 0.5f);
          }
        }
        p.set(b, 0, from, w, n);
      }
    });
  }

  private static float edge(float v, float lo, float hi) {
    if (v < lo - 8 || v > hi + 8) return 0;
    return v < lo ? (v - lo + 8) / 8 : v > hi ? (hi + 8 - v) / 8 : 1;
  }

  /** Làm mờ kiểu Gauss tại chỗ, mép ảnh lặp lại điểm ngoài cùng. */
  static void blur(final float[] a, final int w, final int h, double sigma) {
    if (sigma < 0.2) return;
    final int r = (int) Math.ceil(sigma * 3);
    final float[] g = new float[r + 1];
    double sum = 0;
    for (int i = 0; i <= r; i++) {
      g[i] = (float) Math.exp(-i * i / (2 * sigma * sigma));
      sum += i == 0 ? g[i] : 2 * g[i];
    }
    for (int i = 0; i <= r; i++) g[i] /= sum;
    final float[] mid = new float[a.length];
    rows(0, h, Math.max(8, h / THREADS + 1), new Rows() {
      @Override public void run(int from, int to) {
        for (int y = from; y < to; y++) for (int x = 0, o = y * w; x < w; x++) {
          float s = a[o + x] * g[0];
          for (int i = 1; i <= r; i++) s += (a[o + Math.max(0, x - i)] + a[o + Math.min(w - 1, x + i)]) * g[i];
          mid[o + x] = s;
        }
      }
    });
    rows(0, h, Math.max(8, h / THREADS + 1), new Rows() {
      @Override public void run(int from, int to) {
        for (int y = from; y < to; y++) {
          int o = y * w;
          for (int x = 0; x < w; x++) a[o + x] = mid[o + x] * g[0];
          for (int i = 1; i <= r; i++) {
            int up = Math.max(0, y - i) * w, down = Math.min(h - 1, y + i) * w;
            for (int x = 0; x < w; x++) a[o + x] += (mid[up + x] + mid[down + x]) * g[i];
          }
        }
      }
    });
  }

  // ---------- Trang điểm ----------
  /** Vùng đa giác viền mềm, tính ở cỡ nhỏ rồi nội suy vì viền đã mờ. */
  private static final class Mask {
    final int x0, y0, k, w, h;
    final float[] a;

    Mask(double[] shape, double[] hole, double sigma) {
      double l = 1e9, t = 1e9, r = -1e9, b = -1e9;
      for (int i = 0; i < shape.length; i += 2) {
        l = Math.min(l, shape[i]);
        r = Math.max(r, shape[i]);
        t = Math.min(t, shape[i + 1]);
        b = Math.max(b, shape[i + 1]);
      }
      k = Math.max(1, (int) (sigma / 3));
      x0 = (int) Math.floor(l - sigma * 3) - k;
      y0 = (int) Math.floor(t - sigma * 3) - k;
      w = (int) ((r + sigma * 3 - x0) / k) + 3;
      h = (int) ((b + sigma * 3 - y0) / k) + 3;
      a = fill(shape);
      if (hole != null) {
        float[] m = fill(hole);
        for (int i = 0; i < a.length; i++) a[i] *= 1 - m[i];
      }
      blur(a, w, h, sigma / k);
    }

    /** Tô đa giác, mỗi ô chia 4 hàng con để mép không răng cưa. */
    private float[] fill(double[] p) {
      float[] o = new float[w * h];
      double[] hit = new double[p.length / 2];
      for (int s = 0; s < h * 4; s++) {
        double y = y0 + (s + 0.5) / 4 * k;
        int n = 0;
        for (int i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
          if (p[i + 1] > y == p[j + 1] > y) continue;
          hit[n++] = (p[i] + (y - p[i + 1]) / (p[j + 1] - p[i + 1]) * (p[j] - p[i]) - x0) / k;
        }
        java.util.Arrays.sort(hit, 0, n);
        for (int i = 0; i + 1 < n; i += 2) for (int x = Math.max(0, (int) hit[i]); x < Math.min(w, hit[i + 1]); x++)
          o[s / 4 * w + x] += (float) (Math.min(x + 1, hit[i + 1]) - Math.max(x, hit[i])) / 4;
      }
      return o;
    }

    float at(int x, int y) {
      float fx = (x + 0.5f - x0) / k - 0.5f, fy = (y + 0.5f - y0) / k - 0.5f;
      if (fx < 0 || fy < 0 || fx >= w - 1 || fy >= h - 1) return 0;
      int i = (int) fx, j = (int) fy, o = j * w + i;
      fx -= i;
      fy -= j;
      return (a[o] * (1 - fx) + a[o + 1] * fx) * (1 - fy) + (a[o + w] * (1 - fx) + a[o + w + 1] * fx) * fy;
    }
  }

  /**
   * Bớt son ở răng: lưới khuôn mặt có lúc lệch vài điểm ảnh nên son lem lên răng khi cười (spareTeeth của bản Windows).
   * So độ đỏ (đỏ trên xanh lá) với chính môi trong ảnh, nên đèn vàng hay ảnh đã chỉnh màu vẫn phân biệt được.
   * Chỉ xét sát mép miệng, để vệt bóng giữa môi vẫn được tô.
   */
  private static final class Teeth {
    private final double[] mouth;
    private final double reach, soft;
    private final float usual;

    Teeth(Pixels p, Mask lips, double[] mouth, double size) {
      this.mouth = mouth;
      reach = size * 0.015;
      soft = Math.max(0.5, size * 0.005);
      int x0 = Math.max(0, lips.x0), x1 = Math.min(p.width(), lips.x0 + lips.w * lips.k), n = Math.max(0, x1 - x0), y1 = Math.min(p.height(), lips.y0 + lips.h * lips.k);
      // Mặt lớn thì lấy cách quãng, trung vị không đổi.
      int step = 1 + n / 300;
      int[] row = new int[n];
      float[] all = new float[(n / step + 1) * (Math.max(0, y1 - Math.max(0, lips.y0)) / step + 1)];
      int c = 0;
      for (int y = Math.max(0, lips.y0); y < y1 && n > 0; y += step) {
        p.get(row, x0, y, n, 1);
        for (int x = 0; x < n; x += step) if (lips.at(x0 + x, y) > 0.78f) all[c++] = red(row[x]);
      }
      java.util.Arrays.sort(all, 0, c);
      usual = c == 0 ? 0 : all[c / 2];
    }

    /** Phần son còn giữ ở điểm này, 0..1. */
    float keep(int v, int x, int y) {
      float lip = lip(v, usual);
      return lip >= 1 ? 1 : 1 - near(x + 0.5, y + 0.5) * (1 - lip);
    }

    /** 1 trong khoảng miệng, giảm dần về 0 ngay ngoài mép. */
    private float near(double x, double y) {
      boolean in = false;
      double best = 1e18;
      for (int i = 0, j = mouth.length - 2; i < mouth.length; j = i, i += 2) {
        double ax = mouth[j], ay = mouth[j + 1], bx = mouth[i], by = mouth[i + 1], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
        if (ay > y != by > y && x < ax + (y - ay) / dy * dx) in = !in;
        double k = l == 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)), ex = ax + k * dx - x, ey = ay + k * dy - y;
        best = Math.min(best, ex * ex + ey * ey);
      }
      return in ? 1 : (float) Math.min(1, Math.max(0, 0.5 + (reach - Math.sqrt(best)) / (2 * soft)));
    }
  }

  private static float red(int v) { return ((v >> 16 & 255) + 1f) / ((v >> 8 & 255) + 1f); }

  /** Răng ít đỏ hơn môi khoảng 25 đến 30%, vệt bóng trên môi chỉ khoảng 15%. */
  static float lip(int v, float usual) { return usual <= 0 ? 1 : Math.min(1, Math.max(0, (red(v) / usual - 0.73f) / 0.08f)); }

  private static double[] scaled(double[] p, int w, int h) {
    double[] o = new double[p.length];
    for (int i = 0; i < p.length; i += 2) {
      o[i] = p[i] * w;
      o[i + 1] = p[i + 1] * h;
    }
    return o;
  }

  private static void paint(final Pixels p, final Tune t, Face f) {
    int w = p.width(), h = p.height();
    Face px = new Face(scaled(f.oval, w, h), scaled(f.lips, w, h), scaled(f.mouth, w, h), scaled(f.cheeks, w, h));
    double[] b = px.box();
    final int x0 = Math.max(0, (int) Math.floor(b[0])), y0 = Math.max(0, (int) Math.floor(b[1]));
    final int n = Math.min(w, (int) Math.ceil(b[0] + b[2])) - x0, y1 = Math.min(h, (int) Math.ceil(b[1] + b[3]));
    if (n <= 0 || y1 <= y0) return;
    // Mặt quay nghiêng thì bề ngang hẹp lại, lấy thêm theo bề cao để má hồng không teo mất.
    double size = Math.max(b[2], b[3] * 0.7);
    final float lipMax = t.lips / 100f * 0.8f, blushMax = t.blush / 100f * 0.38f;
    final Mask lips = lipMax > 0 ? new Mask(px.lips, px.mouth, Math.max(0.5, size * 0.008)) : null;
    // Đo môi trước khi tô má, vì má hồng có thể lan sát miệng.
    final Teeth teeth = lips != null ? new Teeth(p, lips, px.mouth, size) : null;
    final Mask oval = blushMax > 0 ? new Mask(px.oval, null, Math.max(0.5, size * 0.03)) : null;
    final float r = (float) (size * 0.24);
    final double[] c = px.cheeks;
    rows(y0, y1, 48, new Rows() {
      @Override public void run(int from, int to) {
        int[] d = new int[n * (to - from)];
        p.get(d, x0, from, n, to - from);
        for (int y = from, i = 0; y < to; y++) for (int x = x0; x < x0 + n; x++, i++) {
          if (oval != null) {
            // Hai quầng tròn mờ dần ở gò má, không lem ra ngoài khuôn mặt.
            float a = 1 - (1 - glow(x + 0.5 - c[0], y + 0.5 - c[1], r)) * (1 - glow(x + 0.5 - c[2], y + 0.5 - c[3], r));
            if (a > 0) d[i] = tint(d[i], a * oval.at(x, y) * blushMax, Tune.BLUSH[t.shade], 0.97f);
          }
          float a = lips == null ? 0 : lips.at(x, y);
          if (a > 0) d[i] = tint(d[i], a * teeth.keep(d[i], x, y) * lipMax, Tune.LIP[t.shade], (float) Tune.DEPTH[t.shade]);
        }
        p.set(d, x0, from, n, to - from);
      }
    });
  }

  private static float glow(double dx, double dy, float r) {
    if (Math.abs(dx) >= r || Math.abs(dy) >= r) return 0;
    float d = (float) Math.sqrt(dx * dx + dy * dy) / r;
    return d >= 1 ? 0 : d < 0.35f ? 1 - d / 0.35f * 0.28f : d < 0.7f ? 0.72f - (d - 0.35f) / 0.35f * 0.52f : 0.2f - (d - 0.7f) / 0.3f * 0.2f;
  }

  /** Chỉ mượn sắc của màu son, độ sáng lấy theo chính điểm đó: giữ được bóng, nếp môi, và hợp cả da sáng lẫn da ngăm. */
  static int tint(int v, float a, int color, float depth) {
    if (a <= 0.002f) return v;
    int cr = color >> 16 & 255, cg = color >> 8 & 255, cb = color & 255, r = v >> 16 & 255, g = v >> 8 & 255, b = v & 255;
    float k = (0.299f * r + 0.587f * g + 0.114f * b) / (0.299f * cr + 0.587f * cg + 0.114f * cb) * depth;
    return v & 0xff000000 | mix(r, cr * k, a) << 16 | mix(g, cg * k, a) << 8 | mix(b, cb * k, a);
  }

  private static int mix(int old, float to, float a) { return (int) (old + (Math.min(255, to) - old) * a + 0.5f); }
}
