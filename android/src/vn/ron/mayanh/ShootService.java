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
import android.net.Uri;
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
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Chạy nền: đọc máy ảnh và đưa ảnh lên web, kể cả khi tắt màn hình hoặc mở app khác. */
public class ShootService extends Service implements Uploader.Watch, Camera.Shots {
  enum State { IDLE, WAITING, NEED_PERMISSION, CONNECTING, READY, ERROR }

  static final class Pic {
    final String id, name;
    final Bitmap image;
    Pic(String id, String name, Bitmap image) {
      this.id = id;
      this.name = name;
      this.image = image;
    }
  }

  /** Những gì màn hình cần vẽ. Chỉ đọc và ghi khi giữ khoá của lớp. */
  static State state = State.IDLE;
  static String event, title = "", model = "", message = "", trouble;
  static int got, sent, skipped, trashed;
  /** Ảnh chọn trong điện thoại còn phải chép, số ảnh không chép được và lý do. */
  static int picking, pickFailed;
  static String pickError = "";
  /** Đang tự lấy ảnh vừa chụp bằng app Camera của điện thoại. */
  static boolean phone;
  static boolean login;
  static final List<Pic> recent = new ArrayList<Pic>();
  static final Log log = new Log();
  static Runnable screen;
  private static ShootService live;
  private static final Handler main = new Handler(Looper.getMainLooper());

  private Desk desk;
  private Store store;
  private Store intake;
  private Thread editor;
  private final Object bell = new Object();
  private volatile boolean editing = true;
  private Uploader uploader;
  private Thread camera;
  private volatile Thread watcher;
  private Importer importer;
  private final ExecutorService copier = Executors.newSingleThreadExecutor();
  private volatile boolean shooting;
  private volatile boolean nudge;
  private File temp;
  private PowerManager.WakeLock awake;
  private WifiManager.WifiLock wifi;
  private ConnectivityManager.NetworkCallback net;

  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("ron", MODE_PRIVATE); }
  static Api api(Context c) { return new Api(prefs(c).getString("server", MainActivity.SERVER), prefs(c).getString("token", null)); }
  static Desk desk(Context c) { return new Desk(c.getFilesDir()); }
  static Store store(Context c) { return desk(c).out; }
  /** Chỉnh ảnh sau khi chụp: Desk.OFF, AUTO hoặc EACH. */
  static int mode(Context c) { return prefs(c).getInt("chinh", Desk.OFF); }
  static Tune tune(Context c) { return Tune.read(prefs(c).getString("muc", "{}")); }
  /** Số ảnh không chỉnh được nên gửi như lúc chụp. */
  static int unedited;
  /** Có ảnh mới để chỉnh. Dịch vụ chưa chạy thì mở lên. */
  static void edit(Context c) {
    synchronized (ShootService.class) {
      if (live != null) {
        live.poke();
        return;
      }
    }
    start(c, null, null);
  }

  /** Bắt đầu chụp vào một sự kiện; event null thì chỉ đưa nốt ảnh còn chờ lên. */
  static void start(Context c, String event, String title) {
    Intent i = new Intent(c, ShootService.class).putExtra("event", event).putExtra("title", title);
    if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
    else c.startService(i);
  }

  /** Đưa ảnh có sẵn trong điện thoại vào hàng chờ. Quyền đọc ảnh được chuyển cho dịch vụ nên tắt màn hình vẫn chép tiếp. */
  static void pick(Context c, String event, String title, List<Uri> all) {
    // Mỗi lần gửi không quá nhiều, vì Android giới hạn cỡ của một lời gọi.
    for (int from = 0; from < all.size(); from += 100) {
      android.content.ClipData d = null;
      for (Uri u : all.subList(from, Math.min(all.size(), from + 100))) {
        if (d == null) d = android.content.ClipData.newRawUri("", u);
        else d.addItem(new android.content.ClipData.Item(u));
      }
      Intent i = new Intent(c, ShootService.class).putExtra("pick", event).putExtra("title", title).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      i.setClipData(d);
      c.startForegroundService(i);
    }
  }

  static void startPhone(Context c, String event, String title) {
    c.startForegroundService(new Intent(c, ShootService.class).putExtra("event", event).putExtra("title", title).putExtra("phone", true));
  }

  static synchronized void stopPhone() {
    phone = false;
    if (live != null) live.redraw();
  }

  static synchronized void stopShooting() { if (live != null) live.endShoot(); }
  static synchronized void retry() { if (live != null) live.uploader.retry(); }
  /** Đổi cỡ ảnh gửi lên, tính từ ảnh chưa gửi. */
  static synchronized void side(Context c, int side) {
    prefs(c).edit().putInt("side", side).apply();
    if (live != null) live.uploader.side = side;
  }
  /** Bỏ ảnh vừa xoá khỏi hàng ảnh mới. */
  static synchronized void forget(java.util.Collection<String> ids) {
    for (int i = recent.size(); i-- > 0; ) if (ids.contains(recent.get(i).id)) recent.remove(i);
  }
  static synchronized long speed() { return live == null ? 0 : live.uploader.speed(); }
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
    desk = desk(this);
    store = desk.out;
    importer = new Importer(this, desk);
    uploader = new Uploader(store, api(this), new Images(), this, log);
    uploader.side = prefs(this).getInt("side", 0);
    synchronized (ShootService.class) { live = this; }
    awake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ron:chup");
    awake.acquire();
    wifi = ((WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE)).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "ron:chup");
    wifi.acquire();
    net = new ConnectivityManager.NetworkCallback() {
      private Network last;
      @Override public void onAvailable(Network n) {
        // Đổi từ Wi-Fi sang di động hoặc ngược lại: lần gửi dở trên đường cũ có thể treo cả phút, nên bỏ và gửi lại ngay.
        if (last != null && !last.equals(n)) cut("đổi mạng", 0);
        last = n;
        uploader.wake(null);
      }
    };
    ((ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE)).registerDefaultNetworkCallback(net);
    uploader.start();
    editor = new Thread("ban-chinh") { @Override public void run() { editAll(); } };
    editor.start();
    hang = new Thread("canh-mang") { @Override public void run() { guard(); } };
    hang.start();
  }

  // ---------- Mạng bị treo ----------
  private Thread hang;
  private static final int STUCK = 20000;

  private void cut(String why, long ms) {
    int n = Api.cut(ms);
    if (n > 0) log.add(why + ", gửi lại " + n + " lần gọi dở");
  }

  /** Android không giới hạn thời gian gửi: Wi-Fi yếu có thể treo nhiều phút. 20 giây gần như không có byte nào đi, về thì gửi lại. */
  private void guard() {
    int uid = android.os.Process.myUid();
    long seen = 0, since = System.nanoTime() / 1000000;
    try {
      while (editing) {
        Thread.sleep(4000);
        long bytes = android.net.TrafficStats.getUidTxBytes(uid) + android.net.TrafficStats.getUidRxBytes(uid), now = System.nanoTime() / 1000000;
        // Gói gửi lại khi nghẽn cũng được đếm, nên vài KB coi như đứng yên.
        if (bytes < 0 || Math.abs(bytes - seen) > 16384 || !Api.waiting(STUCK)) {
          seen = bytes;
          since = now;
        } else if (now - since >= STUCK) {
          cut("mạng treo", STUCK);
          since = now;
        }
      }
    } catch (InterruptedException e) {
      // dừng
    }
  }

  // ---------- Chỉnh ảnh ----------
  private void poke() { synchronized (bell) { bell.notifyAll(); } }

  private void editAll() {
    try {
      desk.recover();
    } catch (IOException e) {
      log.add("chỉnh ảnh dở: " + e);
    }
    Images images = new Images();
    try {
      while (editing) {
        List<Store.Shot> all = desk.auto.all();
        if (all.isEmpty()) {
          synchronized (bell) { if (desk.auto.all().isEmpty() && editing) bell.wait(5000); }
          continue;
        }
        // Ảnh mới nhất trước, để khách vừa chụp xong thấy ngay.
        Store.Shot s = all.get(all.size() - 1);
        long from = System.currentTimeMillis();
        try {
          String own = desk.tune(s);
          Tune t = own == null ? tune(this) : Tune.read(own);
          images.sample(this, s.file);
          if (t.any()) {
            FaceFinder finder = t.makeup() ? TfNet.finder(this) : null;
            File temp = new File(s.file.getParentFile(), "chinh.part");
            images.edit(s.file, temp, uploader.side, t, finder, log);
            desk.done(s, temp);
            log.add("chỉnh " + s.name + " " + (System.currentTimeMillis() - from) + " ms");
          } else desk.pass(s);
        } catch (IOException e) {
          // Hết chỗ trống hoặc lỗi ghi: giữ ảnh, thử lại sau.
          log.add("chỉnh " + s.name + ": " + e);
          synchronized (bell) { if (editing) bell.wait(5000); }
          try {
            desk.recover();
          } catch (IOException x) {
            // vẫn chưa ghi được, vòng sau thử tiếp
          }
        } catch (RuntimeException | OutOfMemoryError e) {
          log.add("chỉnh " + s.name + ": " + e);
          synchronized (ShootService.class) { unedited++; }
          try {
            desk.pass(s);
          } catch (IOException x) {
            synchronized (bell) { if (editing) bell.wait(5000); }
          }
        }
        uploader.wake(null);
        changed(trouble, login);
      }
    } catch (InterruptedException e) {
      // dừng
    }
  }

  @Override public int onStartCommand(Intent i, int flags, int id) {
    show();
    String e = i == null ? null : i.getStringExtra("event");
    if (e != null) {
      synchronized (ShootService.class) {
        open(e, i.getStringExtra("title"));
        if (i.getBooleanExtra("phone", false) && !phone) {
          phone = true;
          watchPhone(e);
        }
        if (!shooting) {
          shooting = true;
          state = State.WAITING;
          camera = new Thread("may-anh") { @Override public void run() { shoot(); } };
          camera.start();
        }
      }
    } else if (i != null && i.getStringExtra("pick") != null && i.getClipData() != null) {
      String to = i.getStringExtra("pick");
      synchronized (ShootService.class) {
        if (!shooting) open(to, i.getStringExtra("title"));
        if (picking == 0) {
          pickFailed = 0;
          pickError = "";
        }
        picking += i.getClipData().getItemCount();
      }
      for (int n = 0; n < i.getClipData().getItemCount(); n++) copy(to, i.getClipData().getItemAt(n).getUri());
    } else changed(null, login);
    redraw();
    return START_NOT_STICKY;
  }

  private static void open(String e, String name) {
    if (!e.equals(event)) {
      got = sent = skipped = trashed = unedited = 0;
      recent.clear();
    }
    event = e;
    title = name;
  }

  // ---------- Ảnh trong điện thoại ----------
  private void copy(final String to, final Uri u) {
    copier.execute(new Runnable() {
      @Override public void run() {
        String bad = null;
        boolean added = false;
        try {
          added = importer.bring(to, u);
        } catch (IOException | RuntimeException e) {
          log.add("chép ảnh: " + e);
          bad = e.getMessage() == null ? "Không đọc được ảnh." : e.getMessage();
        } catch (OutOfMemoryError e) {
          log.add("chép ảnh: hết bộ nhớ");
          bad = "Ảnh quá lớn so với bộ nhớ của điện thoại này.";
        }
        synchronized (ShootService.class) {
          picking--;
          if (added && to.equals(event)) got++;
          if (bad != null) {
            pickFailed++;
            pickError = bad;
          }
        }
        uploader.wake(null);
        poke();
        changed(trouble, login);
      }
    });
  }

  /** Ảnh mới của app Camera được đưa vào hàng chờ ngay khi ghi xong. */
  private void watchPhone(final String to) {
    if (watcher != null) watcher.interrupt();
    watcher = new Thread("dien-thoai") {
      @Override public void run() {
        try {
          Importer.Fresh fresh = importer.new Fresh();
          // Vừa bấm dừng thì xem thêm vài nhịp, để không sót tấm cuối đang ghi.
          for (int left = 6; left > 0 && watcher == this; left = phone ? 6 : left - 1) {
            List<Uri> all = fresh.look();
            synchronized (ShootService.class) {
              if (picking == 0 && !all.isEmpty()) {
                pickFailed = 0;
                pickError = "";
              }
              picking += all.size();
            }
            for (Uri u : all) copy(to, u);
            Thread.sleep(400);
          }
        } catch (InterruptedException e) {
          // dừng
        } catch (RuntimeException e) {
          log.add("xem ảnh điện thoại: " + e);
          synchronized (ShootService.class) {
            phone = false;
            pickFailed++;
            pickError = "Điện thoại không cho xem ảnh vừa chụp. Hãy cấp quyền xem tất cả ảnh cho app.";
          }
        }
        if (watcher == this) watcher = null;
        changed(trouble, login);
      }
    };
    watcher.start();
  }

  private void endShoot() {
    shooting = false;
    phone = false;
    if (camera != null) camera.interrupt();
  }

  @Override public void onDestroy() {
    shooting = false;
    watcher = null;
    copier.shutdownNow();
    editing = false;
    hang.interrupt();
    poke();
    uploader.stop();
    ((ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE)).unregisterNetworkCallback(net);
    if (wifi.isHeld()) wifi.release();
    if (awake.isHeld()) awake.release();
    synchronized (ShootService.class) {
      if (live == this) live = null;
      phone = false;
      picking = 0;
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
            int[] e = pipe.event();
            if (e != null) {
              if (names.add(e[0])) log.add("sự kiện " + Ptp.hex(e[0]));
              c.event(e[0], e[1]);
              nudge = true;
            } else if (System.currentTimeMillis() - from < 100) {
              try {
                Thread.sleep(300);
              } catch (InterruptedException x) {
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
    intake = desk.intake(mode(this));
    temp = intake.temp(event);
    return Store.synced(temp);
  }
  @Override public void save(String name, long size) throws IOException {
    intake.keep(temp, name);
    synchronized (ShootService.class) { got++; }
    uploader.wake(null);
    poke();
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
        recent.add(0, new Pic(id, s.name, b));
        if (recent.size() > 18) recent.remove(recent.size() - 1);
      }
    }
  }

  @Override public void trashed(Store.Shot s) {
    synchronized (ShootService.class) { if (s.event.equals(event)) trashed++; }
  }

  @Override public void changed(String t, boolean out) {
    synchronized (ShootService.class) {
      trouble = t;
      login = out;
    }
    redraw();
    // Hết ảnh chờ và không còn chụp thì tự tắt.
    if (idle()) main.post(new Runnable() {
      @Override public void run() { if (idle()) stopSelf(); }
    });
  }

  private boolean idle() { return !shooting && watcher == null && picking == 0 && !uploader.pending() && desk.auto.all().isEmpty(); }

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
    int wait = store.all().size() + desk.auto.all().size(), hand = desk.wait.all().size();
    String head = state == State.READY ? "Đã nối " + model : phone ? "Đang lấy ảnh chụp bằng điện thoại" : shooting ? "Chưa nối máy ảnh" : "Đang đưa ảnh lên web";
    Notification n = new Notification.Builder(this, "chup").setSmallIcon(android.R.drawable.ic_menu_camera).setContentTitle(head)
      .setContentText(sent + " ảnh đã lên web" + (wait > 0 ? ", " + wait + " đang gửi" : "") + (hand > 0 ? ", " + hand + " chờ chỉnh" : "")).setOngoing(true).setOnlyAlertOnce(true)
      .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)).build();
    if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
    else startForeground(1, n);
  }
}
