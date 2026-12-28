package vn.ron.mayanh;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * Tìm khuôn mặt và các điểm trên mặt bằng hai mô hình trong face_landmarker.task của MediaPipe, cùng bộ với bản Windows.
 * Phần chạy mô hình nằm sau Net; các bước trước và sau làm lại theo MediaPipe.
 */
final class FaceFinder {
  interface Net {
    /** Vào 128 x 128 x 3 từ -1 tới 1. Ra 896 x 16 số khung và 896 điểm số. */
    void detect(float[] in, float[] boxes, float[] scores);
    /** Vào 256 x 256 x 3 từ 0 tới 1. Ra 478 x 3 toạ độ; trả về độ chắc là có mặt, dương là có. */
    float mesh(float[] in, float[] points);
  }

  // Số thứ tự điểm trên lưới mặt 478 điểm của MediaPipe, như src/renderer/src/lib/faces.ts.
  private static final int[] OVAL = {10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109};
  private static final int[] LIPS = {61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185};
  private static final int[] MOUTH = {78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191};
  private static final int[] CHEEKS = {50, 280};
  /** Cạnh dài của ảnh đưa vào dò. */
  static final int SIDE = 1600;
  private static final double SMALL_FACE = 0.09;
  private static final int MOST = 12;

  private final Net net;
  private int[] image;
  private int w, h;

  FaceFinder(Net net) { this.net = net; }

  synchronized List<Face> find(int[] argb, int width, int height) {
    image = argb;
    w = width;
    h = height;
    try {
      List<Face> found = new ArrayList<Face>();
      // Cả ảnh trước, rồi các phần chồng nhau để thấy mặt nhỏ khi khách đứng xa hoặc chụp đông người.
      scan(found, 0, 0, 1, 1);
      for (double x : new double[] {0, 0.25, 0.5}) for (double y : new double[] {0, 0.4}) scan(found, x, y, 0.5, 0.6);
      boolean small = false;
      for (Face f : found) small |= f.box()[2] < SMALL_FACE;
      if (small) for (double x : new double[] {0, 0.175, 0.35, 0.525, 0.7}) for (double y : new double[] {0, 0.2, 0.4, 0.6}) scan(found, x, y, 0.3, 0.4);
      return merge(found);
    } finally {
      image = null;
    }
  }

  private void scan(List<Face> out, double x, double y, double tw, double th) {
    int px = (int) Math.round(x * w), py = (int) Math.round(y * h), pw = (int) Math.round(tw * w), ph = (int) Math.round(th * h);
    for (double[] d : detect(px, py, pw, ph)) {
      Face f = mesh(d, px, py, pw, ph);
      if (f == null) continue;
      double[] b = f.box();
      // Mặt bị mép vùng dò cắt ngang thì bỏ, vùng bên cạnh sẽ thấy trọn. Mép ngoài của ảnh thì vẫn nhận.
      if (x > 0 && b[0] < x || y > 0 && b[1] < y || x + tw < 1 && b[0] + b[2] > x + tw || y + th < 1 && b[1] + b[3] > y + th) continue;
      out.add(f);
    }
  }

  private static List<Face> merge(List<Face> found) {
    List<Face> out = new ArrayList<Face>();
    for (Face f : found) {
      boolean same = false;
      double[] b = f.box();
      for (Face o : out) {
        double[] c = o.box();
        same |= Math.abs(f.cheeks[0] + f.cheeks[2] - o.cheeks[0] - o.cheeks[2]) < Math.max(b[2], c[2]) && Math.abs(f.cheeks[1] + f.cheeks[3] - o.cheeks[1] - o.cheeks[3]) < Math.max(b[3], c[3]);
      }
      if (!same) out.add(f);
    }
    return out;
  }

  /** Lấy ô vuông cạnh `size` quanh (cx, cy), xoay góc `angle`, thành size n x n. Ngoài vùng ảnh con: màu đen, hoặc lặp lại mép. */
  private float[] crop(double cx, double cy, double size, double angle, int n, int px, int py, int pw, int ph, boolean black, float lo, float hi) {
    float[] o = new float[n * n * 3];
    double cos = Math.cos(angle) * size / n, sin = Math.sin(angle) * size / n;
    for (int v = 0, i = 0; v < n; v++) for (int u = 0; u < n; u++, i += 3) {
      double a = u + 0.5 - n / 2.0, b = v + 0.5 - n / 2.0, x = cx + a * cos - b * sin - 0.5, y = cy + a * sin + b * cos - 0.5;
      if (black && (x < -0.5 || y < -0.5 || x > pw - 0.5 || y > ph - 0.5)) {
        o[i] = o[i + 1] = o[i + 2] = lo;
        continue;
      }
      x = Math.min(pw - 1, Math.max(0, x));
      y = Math.min(ph - 1, Math.max(0, y));
      int x0 = (int) x, y0 = (int) y, x1 = Math.min(pw - 1, x0 + 1), y1 = Math.min(ph - 1, y0 + 1);
      double fx = x - x0, fy = y - y0;
      int p = image[(py + y0) * w + px + x0], q = image[(py + y0) * w + px + x1], r = image[(py + y1) * w + px + x0], s = image[(py + y1) * w + px + x1];
      for (int c = 0, sh = 16; c < 3; c++, sh -= 8) {
        double m = ((p >> sh & 255) * (1 - fx) + (q >> sh & 255) * fx) * (1 - fy) + ((r >> sh & 255) * (1 - fx) + (s >> sh & 255) * fx) * fy;
        o[i + c] = (float) (lo + (hi - lo) * m / 255);
      }
    }
    return o;
  }

  /** Các mặt trong một vùng: tâm x, y, cạnh ô vuông cần cắt, góc nghiêng; theo điểm ảnh của vùng. */
  private List<double[]> detect(int px, int py, int pw, int ph) {
    int side = Math.max(pw, ph);
    float[] box = new float[896 * 16], score = new float[896];
    net.detect(crop(pw / 2.0, ph / 2.0, side, 0, 128, px, py, pw, ph, true, -1, 1), box, score);
    // Mỗi dòng: điểm số, trái, trên, phải, dưới, mắt x, y, mắt kia x, y; theo tỉ lệ của ô vuông.
    List<double[]> all = new ArrayList<double[]>();
    for (int i = 0; i < 896; i++) {
      double s = 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, score[i]))));
      if (s < 0.5) continue;
      // Ô neo: 16 x 16 ô, mỗi ô 2 neo; rồi 8 x 8 ô, mỗi ô 6 neo.
      int grid = i < 512 ? 16 : 8, cell = i < 512 ? i / 2 : (i - 512) / 6, o = i * 16;
      double ax = (cell % grid + 0.5) / grid, ay = (cell / grid + 0.5) / grid;
      double x = box[o] / 128 + ax, y = box[o + 1] / 128 + ay, bw = box[o + 2] / 128 / 2, bh = box[o + 3] / 128 / 2;
      all.add(new double[] {s, x - bw, y - bh, x + bw, y + bh, box[o + 4] / 128 + ax, box[o + 5] / 128 + ay, box[o + 6] / 128 + ax, box[o + 7] / 128 + ay});
    }
    Collections.sort(all, new Comparator<double[]>() { @Override public int compare(double[] a, double[] b) { return Double.compare(b[0], a[0]); } });
    List<double[]> out = new ArrayList<double[]>();
    // Các khung chồng nhau là một mặt: lấy trung bình theo điểm số.
    while (!all.isEmpty() && out.size() < MOST) {
      double[] top = all.get(0), sum = new double[9];
      List<double[]> rest = new ArrayList<double[]>();
      for (double[] d : all) {
        if (d != top && overlap(top, d) <= 0.3) {
          rest.add(d);
          continue;
        }
        sum[0] += d[0];
        for (int i = 1; i < 9; i++) sum[i] += d[i] * d[0];
      }
      for (int i = 1; i < 9; i++) sum[i] = (sum[i] / sum[0] - 0.5) * side;
      double ang = Math.atan2(sum[8] - sum[6], sum[7] - sum[5]);
      out.add(new double[] {(sum[1] + sum[3]) / 2 + pw / 2.0, (sum[2] + sum[4]) / 2 + ph / 2.0, Math.max(sum[3] - sum[1], sum[4] - sum[2]) * 1.5, ang});
      all = rest;
    }
    return out;
  }

  private static double overlap(double[] a, double[] b) {
    double x = Math.min(a[3], b[3]) - Math.max(a[1], b[1]), y = Math.min(a[4], b[4]) - Math.max(a[2], b[2]);
    if (x <= 0 || y <= 0) return 0;
    return x * y / ((a[3] - a[1]) * (a[4] - a[2]) + (b[3] - b[1]) * (b[4] - b[2]) - x * y);
  }

  private Face mesh(double[] d, int px, int py, int pw, int ph) {
    float[] p = new float[478 * 3];
    if (net.mesh(crop(d[0], d[1], d[2], d[3], 256, px, py, pw, ph, false, 0, 1), p) < 0) return null;
    double cos = Math.cos(d[3]) * d[2], sin = Math.sin(d[3]) * d[2];
    double[] at = new double[478 * 2];
    for (int i = 0; i < 478; i++) {
      double a = p[i * 3] / 256 - 0.5, b = p[i * 3 + 1] / 256 - 0.5;
      at[i * 2] = (px + d[0] + a * cos - b * sin) / w;
      at[i * 2 + 1] = (py + d[1] + a * sin + b * cos) / h;
    }
    return new Face(pick(at, OVAL), pick(at, LIPS), pick(at, MOUTH), pick(at, CHEEKS));
  }

  private static double[] pick(double[] at, int[] which) {
    double[] o = new double[which.length * 2];
    for (int i = 0; i < which.length; i++) {
      o[i * 2] = at[which[i] * 2];
      o[i * 2 + 1] = at[which[i] * 2 + 1];
    }
    return o;
  }
}
