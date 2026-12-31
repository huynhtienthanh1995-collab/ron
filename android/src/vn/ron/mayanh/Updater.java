package vn.ron.mayanh;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import java.io.IOException;
import java.io.OutputStream;
import java.security.MessageDigest;
import org.json.JSONException;
import org.json.JSONObject;

/** Hỏi máy chủ có bản app mới không, tải về và nhờ Android cài. Android chỉ nhận bản ký cùng khoá với bản đang cài. */
final class Updater {
  /** Chỉ đọc và ghi ở luồng màn hình. */
  static JSONObject fresh;
  static String say = "";
  static boolean busy;
  private static long askedAt;
  private static final Handler main = new Handler(Looper.getMainLooper());

  private interface Work { String run() throws Exception; }

  static String version(Context c) {
    try {
      return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionName;
    } catch (PackageManager.NameNotFoundException e) {
      return "";
    }
  }

  private static int code(Context c) {
    try {
      return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode;
    } catch (PackageManager.NameNotFoundException e) {
      return Integer.MAX_VALUE;
    }
  }

  /** Tự hỏi khi mở app, nhiều nhất 6 giờ một lần. */
  static void maybe(Context c) {
    if (askedAt == 0 || System.currentTimeMillis() - askedAt > 6 * 3600000L) check(c, true);
  }

  static void check(Context any, final boolean quiet) {
    if (busy) return;
    final Context c = any.getApplicationContext();
    askedAt = System.currentTimeMillis();
    work(quiet ? "" : "Đang hỏi máy chủ…", new Work() {
      @Override public String run() throws Exception {
        final JSONObject j;
        try {
          j = new JSONObject(new String(ShootService.api(c).fetch("/anh/app.json", false), "UTF-8"));
        } catch (IOException | JSONException e) {
          ShootService.log.add("hỏi bản mới: " + e);
          if (quiet) return "";
          return e instanceof Api.Refused && ((Api.Refused) e).status == 404 ? "Máy chủ chưa có bản app nào để tải." : "Không hỏi được máy chủ. Kiểm tra mạng rồi thử lại.";
        }
        final boolean newer = j.optInt("code") > code(c);
        main.post(new Runnable() { @Override public void run() { fresh = newer ? j : null; } });
        return newer || quiet ? "" : "Bạn đang dùng bản mới nhất.";
      }
    });
  }

  static void install(Context any) {
    if (busy || fresh == null) return;
    final Context c = any.getApplicationContext();
    final JSONObject j = fresh;
    work("Đang tải bản " + j.optString("version") + "…", new Work() {
      @Override public String run() throws Exception {
        try {
          byte[] apk = ShootService.api(c).fetch("/anh/app.apk", false);
          StringBuilder hex = new StringBuilder();
          for (byte b : MessageDigest.getInstance("SHA-256").digest(apk)) hex.append(String.format("%02x", b));
          if (!hex.toString().equals(j.optString("sha256"))) return "File tải về bị lỗi. Bạn thử lại nhé.";
          commit(c, apk);
          return "Chọn Cập nhật khi điện thoại hỏi.";
        } catch (IOException | RuntimeException e) {
          ShootService.log.add("cập nhật: " + e);
          return "Không tải được bản mới. Kiểm tra mạng rồi thử lại.";
        }
      }
    });
  }

  private static void commit(Context c, byte[] apk) throws IOException {
    PackageInstaller all = c.getPackageManager().getPackageInstaller();
    PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
    // Bản tải về phải đúng là app này, không phải app khác.
    p.setAppPackageName(c.getPackageName());
    p.setSize(apk.length);
    int id = all.createSession(p);
    PackageInstaller.Session s = all.openSession(id);
    try {
      OutputStream o = s.openWrite("app", 0, apk.length);
      o.write(apk);
      s.fsync(o);
      o.close();
      // Hệ thống điền kết quả vào intent nên phải là loại sửa được; chỉ gửi tới đúng UpdateReceiver.
      int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
      s.commit(PendingIntent.getBroadcast(c, id, new Intent(c, UpdateReceiver.class).setAction(UpdateReceiver.RESULT), flags).getIntentSender());
    } catch (IOException | RuntimeException e) {
      s.abandon();
      throw e;
    } finally {
      s.close();
    }
  }

  static void tell(String s) {
    say = s;
    if (ShootService.screen != null) ShootService.screen.run();
  }

  private static void work(String now, final Work w) {
    busy = true;
    tell(now);
    new Thread("cap-nhat") {
      @Override public void run() {
        String s;
        try {
          s = w.run();
        } catch (Exception e) {
          ShootService.log.add("cập nhật: " + e);
          s = "Có lỗi khi cập nhật. Bạn thử lại nhé.";
        }
        final String out = s;
        main.post(new Runnable() {
          @Override public void run() {
            busy = false;
            tell(out);
          }
        });
      }
    }.start();
  }
}
