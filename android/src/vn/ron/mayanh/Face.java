package vn.ron.mayanh;

/** Các vùng trang điểm của một khuôn mặt, theo tỉ lệ 0..1 của ảnh. Mỗi vùng là dãy x, y nối tiếp. */
final class Face {
  final double[] oval, lips, mouth, cheeks;

  Face(double[] oval, double[] lips, double[] mouth, double[] cheeks) {
    this.oval = oval;
    this.lips = lips;
    this.mouth = mouth;
    this.cheeks = cheeks;
  }

  /** x, y, rộng, cao của khuôn mặt. */
  double[] box() {
    double a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (int i = 0; i < oval.length; i += 2) {
      a = Math.min(a, oval[i]);
      c = Math.max(c, oval[i]);
      b = Math.min(b, oval[i + 1]);
      d = Math.max(d, oval[i + 1]);
    }
    return new double[] {a, b, c - a, d - b};
  }

  /** Ảnh hiện xoay `turn` độ so với điểm ảnh trong file: đổi toạ độ về theo file. */
  Face unturn(int turn) { return new Face(unturn(oval, turn), unturn(lips, turn), unturn(mouth, turn), unturn(cheeks, turn)); }

  private static double[] unturn(double[] p, int turn) {
    double[] o = new double[p.length];
    for (int i = 0; i < p.length; i += 2) {
      double x = p[i], y = p[i + 1];
      o[i] = turn == 90 ? y : turn == 180 ? 1 - x : turn == 270 ? 1 - y : x;
      o[i + 1] = turn == 90 ? 1 - x : turn == 180 ? 1 - y : turn == 270 ? x : y;
    }
    return o;
  }
}
