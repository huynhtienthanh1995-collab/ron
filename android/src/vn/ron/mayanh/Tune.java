package vn.ron.mayanh;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Mức chỉnh ảnh, cùng thang đo với bản Windows (src/shared/tone.ts, makeup.ts) và app iPhone. 0 là giữ nguyên. */
final class Tune {
  static final String[] SHADES = {"hong", "cam", "do"}, SHADE_NAMES = {"Hồng", "Cam đất", "Đỏ"};
  static final int[] LIP = {0xc8465f, 0xc04a33, 0xb8142a}, BLUSH = {0xe8746f, 0xe67d58, 0xe4685f};
  /** Môi đậm hơn màu môi thật bao nhiêu: 1 là giữ độ sáng cũ. */
  static final double[] DEPTH = {0.88, 0.82, 0.68};

  /** Sáng / tối và Ấm / lạnh: -100 tới 100. Mịn da: 0 tới 10. Son môi, Má hồng: 0 tới 100. */
  int light, warm, smooth, lips, blush, shade;
  /** Những người không trang điểm: điểm giữa mặt x, y theo tỉ lệ của ảnh, nối tiếp. */
  double[] skip = {};

  static Tune read(String json) {
    Tune t = new Tune();
    try {
      JSONObject j = new JSONObject(json);
      t.light = clamp(j.optInt("light"), -100, 100);
      t.warm = clamp(j.optInt("warm"), -100, 100);
      t.smooth = clamp(j.optInt("smooth"), 0, 10);
      t.lips = clamp(j.optInt("lips"), 0, 100);
      t.blush = clamp(j.optInt("blush"), 0, 100);
      for (int i = 0; i < SHADES.length; i++) if (SHADES[i].equals(j.optString("shade"))) t.shade = i;
      JSONArray a = j.optJSONArray("skip");
      t.skip = new double[a == null ? 0 : a.length()];
      for (int i = 0; i < t.skip.length; i++) t.skip[i] = a.optDouble(i);
    } catch (JSONException e) {
      // Chưa đặt mức nào.
    }
    return t;
  }

  String write() {
    try {
      JSONArray a = new JSONArray();
      for (double d : skip) a.put(d);
      return new JSONObject().put("skip", a).put("light", light).put("warm", warm).put("smooth", smooth).put("lips", lips).put("blush", blush).put("shade", SHADES[shade]).toString();
    } catch (JSONException e) {
      throw new IllegalStateException(e);
    }
  }

  boolean tone() { return light != 0 || warm != 0; }
  boolean makeup() { return lips > 0 || blush > 0; }
  boolean any() { return tone() || smooth > 0 || makeup(); }

  boolean skips(Face f) {
    double[] b = f.box();
    for (int i = 0; i + 1 < skip.length; i += 2) if (skip[i] > b[0] && skip[i] < b[0] + b[2] && skip[i + 1] > b[1] && skip[i + 1] < b[1] + b[3]) return true;
    return false;
  }

  /** Những mặt được trang điểm. */
  List<Face> chosen(List<Face> all) {
    List<Face> out = new ArrayList<Face>();
    for (Face f : all) if (!skips(f)) out.add(f);
    return out;
  }

  private static int clamp(int v, int lo, int hi) { return Math.min(hi, Math.max(lo, v)); }
}
