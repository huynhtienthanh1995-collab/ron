package vn.ron.mayanh;

import java.util.ArrayList;
import java.util.List;

/** Nhật ký ngắn trong bộ nhớ, để người dùng gửi lại khi máy ảnh có lỗi. Không ghi mật khẩu hay mã đăng nhập. */
final class Log {
  private final List<String> lines = new ArrayList<String>();
  private final long start = System.currentTimeMillis();

  synchronized void add(String s) {
    lines.add(String.format(java.util.Locale.ROOT, "%.1f %s", (System.currentTimeMillis() - start) / 1000.0, s));
    if (lines.size() > 500) lines.remove(100);
  }

  synchronized String text() {
    StringBuilder b = new StringBuilder();
    for (String s : lines) b.append(s).append('\n');
    return b.toString();
  }
}
