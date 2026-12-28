package vn.ron.mayanh;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

/** Đưa ảnh chờ lên web, hai ảnh một lúc. Mất mạng thì thử mãi; ảnh chỉ bị xoá khỏi điện thoại khi máy chủ đã nhận đủ. */
final class Uploader {
  /** Máy chủ nhận mỗi đoạn tối đa 9 MB. */
  private static final int CHUNK = 4 << 20;

  interface Shrinker {
    /** Ảnh để xem, cạnh dài tối đa `side`. Ném IllegalArgumentException khi không đọc được ảnh. */
    byte[] shrink(File f, int side, int quality) throws IOException;
    /** Giờ chụp ghi trong ảnh, 0 nếu không có. */
    long takenAt(File f);
  }

  interface Watch {
    void sent(Store.Shot s, String id, byte[] thumb);
    /** Ảnh này từng ở trong album và đã bị xoá, nên không đưa lên lại. */
    void trashed(Store.Shot s);
    /** Có gì đổi: trouble là lời báo lỗi chung, null khi bình thường. */
    void changed(String trouble, boolean login);
  }

  private final Store store;
  private final Shrinker shrinker;
  private final Watch watch;
  private final Log log;
  private final Set<String> busy = new HashSet<String>();
  private final Map<String, String> bad = new HashMap<String, String>();
  private final Object decoding = new Object();
  private volatile Api api;
  private volatile boolean stopped;
  private boolean login;

  Uploader(Store store, Api api, Shrinker shrinker, Watch watch, Log log) {
    this.store = store;
    this.api = api;
    this.shrinker = shrinker;
    this.watch = watch;
    this.log = log;
  }

  void start() {
    for (int i = 0; i < 2; i++) {
      Thread t = new Thread("up-" + i) { @Override public void run() { work(); } };
      t.start();
    }
  }

  synchronized void stop() {
    stopped = true;
    notifyAll();
  }

  /** Có ảnh mới, có mạng lại, hoặc vừa đăng nhập lại (a khác null). */
  synchronized void wake(Api a) {
    if (a != null) {
      api = a;
      login = false;
    }
    notifyAll();
  }

  synchronized void retry() {
    bad.clear();
    notifyAll();
  }

  synchronized Map<String, String> bad() { return new HashMap<String, String>(bad); }

  /** Còn ảnh nào có thể tự lên được không (không tính ảnh lỗi). */
  synchronized boolean pending() {
    for (Store.Shot s : store.all()) if (!bad.containsKey(s.file.getPath())) return true;
    return false;
  }

  private synchronized Store.Shot next() throws InterruptedException {
    while (!stopped) {
      if (!login) {
        for (Store.Shot s : store.all()) {
          String key = s.file.getPath();
          if (!bad.containsKey(key) && busy.add(key)) return s;
        }
      }
      wait(5000);
    }
    return null;
  }

  private synchronized void rest(long ms) throws InterruptedException { if (!stopped) wait(ms); }

  private void work() {
    int fails = 0;
    try {
      for (Store.Shot s; (s = next()) != null; ) {
        String trouble = null;
        long pause = 0;
        try {
          one(s);
          fails = 0;
        } catch (Api.Refused e) {
          log.add("lên web " + s.name + ": " + e.status + " " + e.getMessage());
          if (e.status == 401) {
            synchronized (this) { login = true; }
            trouble = e.getMessage();
          } else if (e.status == 507 || e.status == 429 || e.status >= 500) {
            trouble = e.getMessage();
            pause = e.status == 507 ? 60000 : 10000;
          } else if (e.status == 409 || e.status == 410) {
            // Máy chủ quên ảnh đang nhận dở: gửi lại từ đầu, quá vài lần thì coi là lỗi.
            pause = 2000;
            if (++fails > 3) refuse(s, e.getMessage());
          } else refuse(s, e.getMessage());
        } catch (IllegalArgumentException e) {
          refuse(s, "Không đọc được ảnh này.");
        } catch (IOException e) {
          log.add("lên web " + s.name + ": " + e);
          trouble = "Mạng yếu hoặc mất mạng. Cứ chụp tiếp, có mạng lại thì ảnh tự lên.";
          pause = Math.min(15000, 1500L << Math.min(++fails, 4));
        } catch (JSONException e) {
          refuse(s, "Máy chủ trả lời lạ.");
        } finally {
          synchronized (this) { busy.remove(s.file.getPath()); }
        }
        boolean out;
        synchronized (this) { out = login; }
        watch.changed(trouble, out);
        if (pause > 0) rest(pause);
      }
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }

  private synchronized void refuse(Store.Shot s, String why) { bad.put(s.file.getPath(), why); }

  private void one(Store.Shot s) throws IOException, JSONException {
    Api a = api;
    long size = s.file.length();
    long taken = shrinker.takenAt(s.file);
    JSONObject r = a.post("upload-start", new JSONObject().put("event", s.event).put("name", s.name).put("size", size).put("modified", s.at).put("at", taken > 0 ? taken : s.at));
    String id = r.getString("id");
    if ("trash".equals(r.getString("state"))) {
      if (!s.file.delete()) log.add("không xoá được " + s.name);
      watch.trashed(s);
      return;
    }
    byte[] thumb;
    // Mở ảnh 33 triệu điểm tốn bộ nhớ, nên mỗi lúc chỉ mở một ảnh.
    synchronized (decoding) { thumb = shrinker.shrink(s.file, 480, 80); }
    if ("new".equals(r.getString("state"))) {
      if (!r.optBoolean("small")) {
        byte[] view;
        synchronized (decoding) { view = shrinker.shrink(s.file, 2048, 85); }
        a.send(s.event, id, "xem.jpg", 0, view, view.length);
        a.send(s.event, id, "thumb.jpg", 0, thumb, thumb.length);
      }
      RandomAccessFile f = new RandomAccessFile(s.file, "r");
      try {
        byte[] b = new byte[(int) Math.min(CHUNK, size)];
        long have = r.optLong("have");
        for (boolean done = false; !done; ) {
          if (stopped) throw new IOException("dừng");
          int n = (int) Math.min(b.length, size - have);
          f.seek(have);
          f.readFully(b, 0, n);
          JSONObject x = a.send(s.event, id, r.getString("file"), have, b, n);
          have = x.getLong("have");
          done = x.optBoolean("done");
          if (!done && have >= size) throw new IOException("Máy chủ chưa nhận xong ảnh.");
        }
      } finally {
        f.close();
      }
    }
    if (!s.file.delete()) log.add("không xoá được " + s.name);
    watch.sent(s, id, thumb);
  }
}
