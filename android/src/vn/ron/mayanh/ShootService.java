package vn.ron.mayanh;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/** Chạy nền: đọc máy ảnh và đưa ảnh lên web, kể cả khi tắt màn hình hoặc mở app khác. */
public class ShootService extends Service implements Uploader.Watch, Camera.Shots {
  enum State { IDLE, WAITING, NEED_PERMISSION, CONNECTING, READY, ERROR }

  static final class Pic {
    final String name;
    final Bitmap image;
    Pic(String name, Bitmap image) {
      this.name = name;
      this.image = image;
    }
  }

  /** Những gì màn hình cần vẽ. Chỉ đọc và ghi khi giữ khoá của lớp. */
  static State state = State.IDLE;
  static String event, title = "", model = "", message = "", trouble;
  static int got, sent, skipped;
  static boolean login;
  static final List<Pic> recent = new ArrayList<Pic>();
  static final Log log = new Log();
  static Runnable screen;
  private static ShootService live;
  private static final Handler main = new Handler(Looper.getMainLooper());

  private Store store;
  private Uploader uploader;
  private Thread camera;
  private volatile boolean shooting;
  private volatile boolean nudge;
  private File temp;
  private PowerManager.WakeLock awake;
  private WifiManager.WifiLock wifi;
  private ConnectivityManager.NetworkCallback net;

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("ron", MODE_PRIVATE); }
  static Api api(Context c) { return new Api(prefs(c).getString("server", MainActivity.SERVER), prefs(c).getString("token", null)); }
  static Store store(Context c) { return new Store(new File(c.getFilesDir(), "hang")); }

  /** Bắt đầu chụp vào một sự kiện; event null thì chỉ đưa nốt ảnh còn chờ lên. */
  static void start(Context c, String event, String title) {
    Intent i = new Intent(c, ShootService.class).putExtra("event", event).putExtra("title", title);
    if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
    else c.startService(i);
  }

  static synchronized void stopShooting() { if (live != null) live.endShoot(); }
  static synchronized void retry() { if (live != null) live.uploader.retry(); }
  static synchronized void signedIn(Context c) {
    login = false;
    trouble = null;
    if (live != null) live.uploader.wake(api(c));
  }
  static synchronized java.util.Map<String, String> bad() { return live == null ? new java.util.HashMap<String, String>() : live.uploader.bad(); }
  static synchronized boolean isShooting() { return live != null && live.shooting; }

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public void onCreate() {
    super.onCreate();
    store = store(this);
    uploader = new Uploader(store, api(this), new Images(), this, log);
    synchronized (ShootService.class) { live = this; }
    awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ron:chup");
    awake.acquire();
    wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "ron:chup");
    wifi.acquire();
    net = new ConnectivityManager.NetworkCallback() {
      @Override public void onAvailable(Network n) { uploader.wake(null); }
    };
    ((ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE)).registerDefaultNetworkCallback(net);
    uploader.start();
  }

  @Override public int onStartCommand(Intent i, int flags, int id) {
    show();
    String e = i == null ? null : i.getStringExtra("event");
    if (e != null) {
      synchronized (ShootService.class) {
        if (!e.equals(event)) {
          got = sent = skipped = 0;
          recent.clear();
        }
        event = e;
        title = i.getStringExtra("title");
        if (!shooting) {
          shooting = true;
          state = State.WAITING;
          camera = new Thread("may-anh") { @Override public void run() { shoot(); } };
          camera.start();
        }
      }
    } else changed(null, login);
    redraw();
    return START_NOT_STICKY;
  }

  private void endShoot() {
    shooting = false;
    if (camera != null) camera.interrupt();
  }

  @Override public void onDestroy() {
    shooting = false;
    uploader.stop();
    ((ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE)).unregisterNetworkCallback(net);
    if (wifi.isHeld()) wifi.release();
    if (awake.isHeld()) awake.release();
    synchronized (ShootService.class) {
      if (live == this) live = null;
      state = State.IDLE;
    }
    redraw();
    super.onDestroy();
  }

  // ---------- Máy ảnh ----------
  private void set(State s, String m) {
    synchronized (ShootService.class) {
      if (s == state && m.equals(message)) return;
      state = s;
      message = m;
    }
    redraw();
  }

  private void shoot() {
    UsbManager usb = (UsbManager) getSystemService(USB_SERVICE);
    /** Lỗi cần người dùng sửa trên máy ảnh: chờ rút cáp cắm lại mới thử tiếp. */
    int stuck = -1;
    while (shooting) {
      UsbDevice d = UsbPipe.find(usb);
      try {
        if (d == null) {
          stuck = -1;
          set(State.WAITING, "");
        } else if (d.getDeviceId() == stuck) {
          // giữ nguyên lời báo lỗi
        } else if (!usb.hasPermission(d)) set(State.NEED_PERMISSION, "");
        else serve(usb, d);
        Thread.sleep(700);
      } catch (Camera.Stop e) {
        log.add("dừng: " + e.getMessage());
        stuck = d.getDeviceId();
        set(State.ERROR, e.getMessage());
      } catch (IOException e) {
        log.add("lỗi: " + e.getMessage());
        if (UsbPipe.find(usb) != null) set(State.ERROR, e.getMessage() + " Đang thử lại…");
        try {
          Thread.sleep(1500);
        } catch (InterruptedException x) {
          break;
        }
      } catch (InterruptedException e) {
        break;
      } catch (RuntimeException e) {
        log.add("lỗi lạ: " + e);
        set(State.ERROR, "Có lỗi khi đọc máy ảnh. Đang thử lại…");
        try {
          Thread.sleep(3000);
        } catch (InterruptedException x) {
          break;
        }
      }
    }
    synchronized (ShootService.class) {
      shooting = false;
      camera = null;
      state = State.IDLE;
      message = "";
    }
    changed(trouble, login);
  }

  private void serve(UsbManager usb, UsbDevice d) throws IOException, InterruptedException {
    set(State.CONNECTING, "");
    final UsbPipe pipe = new UsbPipe(usb, d);
    Camera cam = null;
    Thread events = null;
    final boolean[] end = {false};
    try {
      cam = Camera.open(d.getVendorId(), new Ptp(pipe, log), this, log, new Camera.Clock() {
        @Override public void sleep(long ms) throws InterruptedException { Thread.sleep(ms); }
      });
      synchronized (ShootService.class) { model = cam.model; }
      final Camera c = cam;
      events = new Thread("su-kien") {
        @Override public void run() {
          java.util.Set<Integer> names = new java.util.HashSet<Integer>();
          while (!end[0]) {
            long from = System.currentTimeMillis();
            int code = pipe.event();
            if (code > 0) {
              if (names.add(code)) log.add("sự kiện " + Ptp.hex(code));
              c.event();
              nudge = true;
            } else if (System.currentTimeMillis() - from < 100) {
              try {
                Thread.sleep(300);
              } catch (InterruptedException e) {
                return;
              }
            }
          }
        }
      };
      events.start();
      set(State.READY, cam.hint);
      while (shooting) {
        nudge = false;
        if (cam.poll()) continue;
        // Có sự kiện mới thì hỏi sớm hơn, nhưng vẫn nghỉ một nhịp.
        for (long left = cam.pause(); left > 0 && shooting; left -= 100) {
          Thread.sleep(100);
          if (nudge) break;
        }
      }
    } finally {
      boolean cut = Thread.interrupted();
      if (!shooting && cam != null) {
        try {
          cam.close();
          cam.ptp.run(0x1003);
        } catch (Exception e) {
          log.add("đóng: " + e.getMessage());
        }
      }
      end[0] = true;
      // Đóng cổng khi luồng sự kiện còn đang đọc có thể làm sập app.
      if (events != null) {
        try {
          events.join(3000);
        } catch (InterruptedException e) {
          cut = true;
        }
      }
      pipe.close();
      if (cut) Thread.currentThread().interrupt();
    }
  }

  @Override public OutputStream begin(String name) throws IOException {
    temp = store.temp(event);
    return Store.synced(temp);
  }
  @Override public void save(String name, long size) throws IOException {
    store.keep(temp, name);
    synchronized (ShootService.class) { got++; }
    uploader.wake(null);
    redraw();
  }
  @Override public void cancel() { if (temp != null) temp.delete(); }
  @Override public void skipped(String name) {
    synchronized (ShootService.class) { skipped++; }
    redraw();
  }

  // ---------- Đưa lên web ----------
  @Override public void sent(Store.Shot s, String id, byte[] thumb) {
    Bitmap b = BitmapFactory.decodeByteArray(thumb, 0, thumb.length);
    synchronized (ShootService.class) {
      if (s.event.equals(event)) {
        sent++;
        recent.add(0, new Pic(s.name, b));
        if (recent.size() > 18) recent.remove(recent.size() - 1);
      }
    }
  }

  @Override public void changed(String t, boolean out) {
    synchronized (ShootService.class) {
      trouble = t;
      login = out;
    }
    redraw();
    // Hết ảnh chờ và không còn chụp thì tự tắt.
    if (!shooting && !uploader.pending()) main.post(new Runnable() {
      @Override public void run() { if (!shooting && !uploader.pending()) stopSelf(); }
    });
  }

  private void redraw() {
    main.post(new Runnable() {
      @Override public void run() {
        synchronized (ShootService.class) { if (live == ShootService.this) show(); }
        if (screen != null) screen.run();
      }
    });
  }

  private void show() {
    NotificationManager m = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
    m.createNotificationChannel(new NotificationChannel("chup", "Chụp và tải ảnh", NotificationManager.IMPORTANCE_LOW));
    int wait = store.all().size();
    String head = state == State.READY ? "Đã nối " + model : shooting ? "Chưa nối máy ảnh" : "Đang đưa ảnh lên web";
    Notification n = new Notification.Builder(this, "chup").setSmallIcon(android.R.drawable.ic_menu_camera).setContentTitle(head)
      .setContentText(sent + " ảnh đã lên web" + (wait > 0 ? ", " + wait + " đang chờ" : "")).setOngoing(true).setOnlyAlertOnce(true)
      .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)).build();
    if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
    else startForeground(1, n);
  }
}
