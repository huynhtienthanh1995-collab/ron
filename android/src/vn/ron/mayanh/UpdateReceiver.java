package vn.ron.mayanh;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Nghe kết quả cài bản mới: mở hộp hỏi của Android, báo lỗi, và nhắc mở lại app khi cài xong. */
public class UpdateReceiver extends BroadcastReceiver {
  static final String RESULT = "vn.ron.mayanh.CAP_NHAT";

  @Override public void onReceive(Context c, Intent i) {
    if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) {
      NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
      m.createNotificationChannel(new NotificationChannel("cap-nhat", "Cập nhật app", NotificationManager.IMPORTANCE_DEFAULT));
      m.notify(2, new Notification.Builder(c, "cap-nhat").setSmallIcon(android.R.drawable.ic_menu_camera).setContentTitle("Đã cập nhật lên bản " + Updater.version(c)).setContentText("Bấm để mở lại app.").setAutoCancel(true)
        .setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)).build());
      return;
    }
    if (!RESULT.equals(i.getAction())) return;
    int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
      if (ask != null) c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
      return;
    }
    if (status == PackageInstaller.STATUS_SUCCESS) return;
    ShootService.log.add("cài bản mới: " + status + " " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
    Updater.tell(status == PackageInstaller.STATUS_FAILURE_ABORTED ? "Bạn chưa đồng ý cài bản mới." : status == PackageInstaller.STATUS_FAILURE_STORAGE ? "Điện thoại hết chỗ trống nên chưa cài được." : "Điện thoại không cài được bản mới. Bấm Gửi nhật ký lỗi để báo.");
  }
}
