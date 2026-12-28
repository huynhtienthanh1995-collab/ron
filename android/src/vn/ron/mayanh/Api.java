package vn.ron.mayanh;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONException;
import org.json.JSONObject;

/** Gọi máy chủ ảnh sự kiện, cùng các đường dẫn với trang /anh. */
final class Api {
  static final class Refused extends IOException {
    final int status;
    Refused(int status, String text) {
      super(text);
      this.status = status;
    }
  }

  /** Các lần gọi đang chạy và lúc bắt đầu, để cắt ngay khi đường mạng cũ không còn dùng được. */
  private static final java.util.Map<HttpURLConnection, Long> LIVE = new java.util.concurrent.ConcurrentHashMap<HttpURLConnection, Long>();

  /** Cắt các lần gọi đã chạy ít nhất `ms`. Bên gọi nhận lỗi mạng rồi thử lại trên đường mới. Trả về số lần gọi bị cắt. */
  static int cut(long ms) {
    int n = 0;
    for (java.util.Map.Entry<HttpURLConnection, Long> e : LIVE.entrySet()) {
      if (System.nanoTime() / 1000000 - e.getValue() < ms) continue;
      LIVE.remove(e.getKey());
      try {
        e.getKey().disconnect();
      } catch (RuntimeException x) {
        // Vừa xong đúng lúc bị cắt.
      }
      n++;
    }
    return n;
  }

  /** Có lần gọi nào đã chạy ít nhất `ms` không. */
  static boolean waiting(long ms) {
    for (long at : LIVE.values()) if (System.nanoTime() / 1000000 - at >= ms) return true;
    return false;
  }

  private final String base;
  private final String token;

  Api(String base, String token) {
    this.base = base;
    this.token = token;
  }

  JSONObject get(String name) throws IOException { return call("GET", name, null, null, 0, 0); }

  JSONObject post(String name, JSONObject body) throws IOException {
    byte[] b = body.toString().getBytes("UTF-8");
    return call("POST", name, "application/json", b, 0, b.length);
  }

  JSONObject send(String event, String id, String file, long at, byte[] data, int length) throws IOException {
    return call("POST", "upload?event=" + event + "&id=" + id + "&file=" + file + "&at=" + at, "application/octet-stream", data, 0, length);
  }

  /** Tải một ảnh nhỏ của album. Đường dẫn này công khai nên không gửi mã đăng nhập. */
  byte[] picture(String path) throws IOException { return fetch(path, false); }

  /** Ảnh nhỏ trong Thùng rác: chỉ tài khoản chính xem được. */
  byte[] trashPicture(String id) throws IOException { return fetch("/api/photos/trash-pic?id=" + id, true); }

  byte[] fetch(String path, boolean signed) throws IOException {
    HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
    try {
      c.setConnectTimeout(15000);
      c.setReadTimeout(30000);
      c.setInstanceFollowRedirects(false);
      if (signed) c.setRequestProperty("authorization", "Photos " + token);
      int status = c.getResponseCode();
      if (status != 200) throw new Refused(status, "Máy chủ trả lời " + status + ".");
      InputStream in = c.getInputStream();
      ByteArrayOutputStream all = new ByteArrayOutputStream();
      byte[] b = new byte[16384];
      for (int n; (n = in.read(b)) > 0; ) all.write(b, 0, n);
      in.close();
      return all.toByteArray();
    } catch (IOException e) {
      c.disconnect();
      throw e;
    }
  }

  private JSONObject call(String method, String name, String type, byte[] body, int from, int length) throws IOException {
    HttpURLConnection c = (HttpURLConnection) new URL(base + "/api/photos/" + name).openConnection();
    boolean clean = false;
    LIVE.put(c, System.nanoTime() / 1000000);
    try {
      c.setRequestMethod(method);
      c.setConnectTimeout(15000);
      c.setReadTimeout(60000);
      // Không đi theo chuyển hướng: mã đăng nhập chỉ được gửi tới đúng máy chủ này.
      c.setInstanceFollowRedirects(false);
      if (token != null) c.setRequestProperty("authorization", "Photos " + token);
      if (body != null) {
        c.setDoOutput(true);
        c.setRequestProperty("content-type", type);
        // Không dùng setFixedLengthStreamingMode: máy chủ trả 401 thì Java ném lỗi mạng thay vì cho đọc câu trả lời.
        OutputStream o = c.getOutputStream();
        o.write(body, from, length);
        o.close();
      }
      int status = c.getResponseCode();
      InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
      ByteArrayOutputStream all = new ByteArrayOutputStream();
      byte[] b = new byte[16384];
      for (int n; in != null && (n = in.read(b)) > 0; ) all.write(b, 0, n);
      if (in != null) in.close();
      clean = true;
      JSONObject j;
      try {
        j = new JSONObject(all.toString("UTF-8"));
      } catch (JSONException e) {
        // Trang đăng nhập của Wi-Fi công cộng, lỗi của proxy: coi như mạng lỗi để còn thử lại.
        throw new IOException("Máy chủ trả lời lạ (" + status + ").");
      }
      if (status != 200) throw new Refused(status, j.optString("error", "Có lỗi, hãy thử lại."));
      return j;
    } catch (RuntimeException e) {
      // Bị cắt giữa chừng, thư viện mạng của Android có khi ném lỗi khác IOException.
      throw new IOException(e);
    } finally {
      LIVE.remove(c);
      // Đọc hết câu trả lời thì để dành đường truyền cho lần gọi sau: mở lại mỗi lần mất tới gần một giây.
      if (!clean) c.disconnect();
    }
  }
}
