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

/**
 * Đưa ảnh chờ lên web theo hai bước: bản xem của mọi ảnh đi trước để ảnh hiện trên web ngay, ảnh gốc gửi tiếp phía sau.
 * Mất mạng thì thử mãi; ảnh chỉ bị xoá khỏi hàng chờ khi máy chủ đã nhận đủ ảnh gốc.
 */
final class Uploader {
  /** Máy chủ nhận mỗi đoạn tối đa 9 MB. */
  private static final int CHUNK = 4 << 20;

  interface Shrinker {
    /** Bản xem (cạnh dài 2048) và ảnh nhỏ (480), đọc file một lần. Ném IllegalArgumentException khi không đọc được ảnh. */
    byte[][] small(File f) throws IOException;
    /** Thu nhỏ chính file này nếu cạnh dài hơn `side`. Trả về false khi giữ nguyên. */
    boolean fit(File f, int side) throws IOException;
    /** Giờ chụp ghi trong ảnh, 0 nếu không có. */
    long takenAt(File f);
  }

  interface Watch {
    /** Ảnh vừa hiện trên web. Ảnh gốc có thể còn đang gửi. */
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
  /** Ảnh đã có bản xem trên máy chủ, chỉ còn thiếu ảnh gốc. */
  private final Map<String, Plan> plans = new HashMap<String, Plan>();
  /** Ảnh đã báo là hiện trên web, để không đếm hai lần khi gửi lại. */
  private final Set<String> told = new HashSet<String>();
  /** Số bản xem đang được gửi: ảnh gốc nhường đường trong lúc đó. */
  private final java.util.concurrent.atomic.AtomicInteger rush = new java.util.concurrent.atomic.AtomicInteger();
  private final java.util.ArrayDeque<long[]> flow = new java.util.ArrayDeque<long[]>();
  /** Cạnh dài tối đa của ảnh gửi lên, 0 là ảnh gốc. */
  volatile int side;
  private volatile Api api;
  private volatile boolean stopped;
  private boolean login;

  private static final class Plan {
    String id, file;
    long have;
    boolean early;
  }

  Uploader(Store store, Api api, Shrinker shrinker, Watch watch, Log log) {
    this.store = store;
    this.api = api;
    this.shrinker = shrinker;
    this.watch = watch;
    this.log = log;
  }

  void start() {
    // Luồng đầu chỉ gửi bản xem, để ảnh vừa chụp không phải chờ ảnh gốc của các ảnh trước.
    for (int i = 0; i < 3; i++) {
      final boolean quick = i == 0;
      Thread t = new Thread("up-" + i) { @Override public void run() { work(quick); } };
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
    plans.clear();
    notifyAll();
  }

  synchronized Map<String, String> bad() { return new HashMap<String, String>(bad); }

  /** Còn ảnh nào có thể tự lên được không (không tính ảnh lỗi). */
  synchronized boolean pending() {
    for (Store.Shot s : store.all()) if (!bad.containsKey(s.file.getPath())) return true;
    return false;
  }

  /** Bản xem: ảnh mới nhất trước, để khách vừa chụp xong thấy ngay. Ảnh gốc: cũ trước. */
  private synchronized Store.Shot next(boolean quick) throws InterruptedException {
    while (!stopped) {
      if (!login) {
        List<Store.Shot> all = store.all();
        if (!quick) for (Store.Shot s : all) if (plans.containsKey(s.file.getPath()) && take(s)) return s;
        for (int i = all.size() - 1; i >= 0; i--) if (!plans.containsKey(all.get(i).file.getPath()) && take(all.get(i))) return all.get(i);
      }
      wait(5000);
    }
    return null;
  }

  private boolean take(Store.Shot s) { return !bad.containsKey(s.file.getPath()) && busy.add(s.file.getPath()); }

  /** Tốc độ gửi trong 15 giây qua, byte mỗi giây; 0 khi chưa đo được. */
  long speed() {
    synchronized (flow) {
      long now = System.currentTimeMillis(), sum = 0, from = now;
      while (!flow.isEmpty() && flow.peekFirst()[1] < now - 15000) flow.removeFirst();
      for (long[] x : flow) {
        sum += x[2];
        from = Math.min(from, x[0]);
      }
      return now - from < 500 ? 0 : sum * 1000 / (now - from);
    }
  }

  private JSONObject send(Api a, String event, String id, String file, long at, byte[] data, int n) throws IOException {
    long from = System.currentTimeMillis();
    JSONObject r = a.send(event, id, file, at, data, n);
    synchronized (flow) { flow.addLast(new long[] {from, System.currentTimeMillis(), n}); }
    return r;
  }

  private synchronized void rest(long ms) throws InterruptedException { if (!stopped) wait(ms); }

  private void work(boolean quick) {
    int fails = 0;
    try {
      for (Store.Shot s; (s = next(quick)) != null; ) {
        String trouble = null;
        long pause = 0;
        try {
          Plan p;
          synchronized (this) { p = plans.get(s.file.getPath()); }
          if (p == null) prepare(s);
          else original(s, p);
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
          synchronized (this) {
            busy.remove(s.file.getPath());
            notifyAll();
          }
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

  private void tell(Store.Shot s, String id, byte[] thumb) {
    synchronized (this) { if (!told.add(s.file.getPath())) return; }
    watch.sent(s, id, thumb);
  }

  private void done(Store.Shot s) {
    if (!s.file.delete()) log.add("không xoá được " + s.name);
    synchronized (this) { told.remove(s.file.getPath()); }
  }

  /** Bước 1: báo máy chủ và gửi bản xem. */
  private void prepare(Store.Shot s) throws IOException, JSONException {
    long from = System.currentTimeMillis();
    rush.incrementAndGet();
    try {
      Api a = api;
      long before = s.file.length();
      // Mở ảnh 33 triệu điểm tốn bộ nhớ, nên mỗi lúc chỉ mở một ảnh.
      if (side > 0) synchronized (decoding) { shrinker.fit(s.file, side); }
      long size = s.file.length();
      long taken = shrinker.takenAt(s.file);
      JSONObject r = a.post("upload-start", new JSONObject().put("event", s.event).put("name", s.name).put("size", size).put("modified", s.at).put("at", taken > 0 ? taken : s.at));
      if ("trash".equals(r.getString("state"))) {
        done(s);
        watch.trashed(s);
        return;
      }
      Plan p = new Plan();
      p.id = r.getString("id");
      boolean fresh = "new".equals(r.getString("state")), known;
      synchronized (this) { known = told.contains(s.file.getPath()); }
      byte[][] small = {null, null};
      // Gửi lại sau khi rớt mạng, máy chủ đã có bản xem: khỏi mở ảnh lần nữa.
      if (!known || (fresh && !r.optBoolean("small"))) synchronized (decoding) { small = shrinker.small(s.file); }
      if (!fresh) {
        tell(s, p.id, small[1]);
        done(s);
        return;
      }
      if (!r.optBoolean("small")) {
        send(a, s.event, p.id, "xem.jpg", 0, small[0], small[0].length);
        send(a, s.event, p.id, "thumb.jpg", 0, small[1], small[1].length);
      }
      p.file = r.getString("file");
      p.have = r.optLong("have");
      p.early = r.optBoolean("early");
      if (p.early) tell(s, p.id, small[1]);
      else if (small[1] != null) thumbs.put(p.id, small[1]);
      synchronized (this) { plans.put(s.file.getPath(), p); }
      log.add("bản xem " + s.name + " " + (System.currentTimeMillis() - from) + " ms, ảnh " + before / 1024 + (size < before ? " > " + size / 1024 : "") + " KB");
    } finally {
      rush.decrementAndGet();
    }
  }

  /** Máy chủ bản cũ chỉ cho ảnh hiện khi có ảnh gốc: giữ ảnh nhỏ tới lúc đó. */
  private final Map<String, byte[]> thumbs = new java.util.concurrent.ConcurrentHashMap<String, byte[]>();

  /** Bước 2: gửi ảnh gốc từng đoạn. Lỗi giữa chừng thì hỏi lại máy chủ đã nhận tới đâu rồi gửi tiếp. */
  private void original(Store.Shot s, Plan p) throws IOException, JSONException, InterruptedException {
    long from = System.currentTimeMillis(), size = s.file.length();
    boolean ok = false;
    RandomAccessFile f = new RandomAccessFile(s.file, "r");
    try {
      byte[] b = new byte[(int) Math.min(CHUNK, size)];
      long have = p.have;
      for (boolean end = false; !end; ) {
        for (int i = 0; p.early && rush.get() > 0 && i < 40 && !stopped; i++) rest(200);
        if (stopped) throw new IOException("dừng");
        int n = (int) Math.min(b.length, size - have);
        f.seek(have);
        f.readFully(b, 0, n);
        JSONObject x = send(api, s.event, p.id, p.file, have, b, n);
        have = x.getLong("have");
        end = x.optBoolean("done");
        if (!end && have >= size) throw new IOException("Máy chủ chưa nhận xong ảnh.");
      }
      ok = true;
    } finally {
      f.close();
      synchronized (this) { plans.remove(s.file.getPath()); }
      byte[] thumb = thumbs.remove(p.id);
      if (ok) {
        if (thumb != null) tell(s, p.id, thumb);
        done(s);
      }
    }
    log.add("ảnh gốc " + s.name + " " + size / 1024 + " KB, " + (System.currentTimeMillis() - from) + " ms");
  }
}
