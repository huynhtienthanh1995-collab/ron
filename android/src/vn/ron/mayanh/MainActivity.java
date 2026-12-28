package vn.ron.mayanh;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.GridLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Màn đăng nhập, rồi bốn tab: Chụp, Ảnh, Sự kiện, Cài đặt. Thêm tính năng thì đặt vào tab hợp với nó. */
public class MainActivity extends Activity {
  static final String SERVER = "https://photo.ronentertainment.com";
  private static final int BG = 0xff131211, CARD = 0xff1e1c1b, LINE = 0xff4a4541, INK = 0xfff6f3f0, SOFT = 0xffb3aca6, ACC = 0xffff6a1a, BAD = 0xffff9d8f, GOOD = 0xff5ccf8a;

  private LinearLayout page;
  private ScrollView scroll;
  private JSONObject event;
  /** Tăng khi đổi màn hình, để kết quả tải chậm của màn trước không chen vào. */
  private volatile int turn;
  private Runnable draw;
  private boolean asked;
  /** Nút lùi của màn con (Thùng rác, Chờ chỉnh, chỉnh ảnh); null khi đang ở màn chính của tab. */
  private Runnable back;
  private static final int SHOOT = 0, PHOTOS = 1, EVENTS = 2, SETTINGS = 3;
  private static final String[] TABS = {"Chụp", "Ảnh", "Sự kiện", "Cài đặt"};
  private static final int[] ICONS = {R.drawable.tab_chup, R.drawable.tab_anh, R.drawable.tab_su_kien, R.drawable.tab_cai_dat};
  private int tab = -1;
  private LinearLayout bar, top, foot;
  private static final int ASK_NOTE = 1, ASK_PHOTOS = 2, PICK = 3, SAMPLE = 4;
  private final ExecutorService loader = Executors.newFixedThreadPool(3), painter = Executors.newSingleThreadExecutor();

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().setStatusBarColor(BG);
    getWindow().setNavigationBarColor(BG);
    scroll = new ScrollView(this);
    scroll.setBackgroundColor(BG);
    scroll.setFillViewport(true);
    LinearLayout root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    root.setBackgroundColor(BG);
    root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
      @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets i) {
        int foot = i.getSystemWindowInsetBottom();
        v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), foot);
        return i;
      }
    });
    page = new LinearLayout(this);
    page.setOrientation(LinearLayout.VERTICAL);
    page.setPadding(dp(20), dp(20), dp(20), dp(40));
    scroll.addView(page);
    // Phần đứng yên phía trên: ảnh xem thử vẫn thấy khi kéo xuống các thanh chỉnh.
    top = new LinearLayout(this);
    top.setOrientation(LinearLayout.VERTICAL);
    top.setPadding(dp(20), dp(12), dp(20), dp(4));
    top.setVisibility(View.GONE);
    root.addView(top, new LinearLayout.LayoutParams(-1, -2));
    root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
    foot = new LinearLayout(this);
    foot.setPadding(dp(16), dp(8), dp(16), dp(8));
    root.addView(foot, new LinearLayout.LayoutParams(-1, -2));
    bar = new LinearLayout(this);
    bar.setBackgroundColor(CARD);
    for (int i = 0; i < TABS.length; i++) {
      final int to = i;
      TextView t = text(TABS[i], 13, SOFT, false);
      t.setGravity(Gravity.CENTER);
      t.setMinHeight(dp(60));
      t.setPadding(0, dp(8), 0, dp(6));
      t.setCompoundDrawablePadding(dp(2));
      t.setCompoundDrawablesWithIntrinsicBounds(0, ICONS[i], 0, 0);
      t.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x40ffffff), null, new android.graphics.drawable.ColorDrawable(Color.WHITE)));
      t.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { go(to); } });
      bar.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
    }
    root.addView(bar, new LinearLayout.LayoutParams(-1, -2));
    setContentView(root);
    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != 0) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTE);
    if (prefs().getString("token", null) == null) loginView("");
    else if (ShootService.isShooting()) shootAgain();
    else eventsView();
  }

  @Override protected void onStart() {
    super.onStart();
    ShootService.screen = new Runnable() { 
      @Override public void run() {
        paintBar();
        if (draw != null) draw.run();
      }
    };
    ShootService.screen.run();
    if (prefs().getString("token", null) != null) Updater.maybe(this);
    if (!ShootService.isShooting() && prefs().getString("token", null) != null && sending(null) > 0) ShootService.start(this, null, null);
  }

  @Override protected void onStop() {
    ShootService.screen = null;
    super.onStop();
  }

  @Override protected void onDestroy() {
    loader.shutdownNow();
    painter.shutdownNow();
    super.onDestroy();
  }

  @Override protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    asked = false;
  }

  @Override public void onBackPressed() {
    if (back != null) back.run();
    else if (tab == EVENTS || tab < 0) super.onBackPressed();
    else go(EVENTS);
  }

  // ---------- Các tab ----------
  private void go(int to) {
    JSONObject e = here();
    if (to == EVENTS) eventsView();
    else if (to == SETTINGS) settingsView();
    else if (e == null || e.optString("id").isEmpty()) {
      eventsView();
      toast("Hãy chọn hoặc tạo sự kiện trước.");
    } else if (to == PHOTOS) albumView(e);
    else shootView(e, false);
  }

  /** Dọn màn hình để vẽ một tab; tab -1 là màn đăng nhập, không có thanh tab. */
  private void open(int to) {
    clear();
    tab = to;
    paintBar();
  }

  private void paintBar() {
    bar.setVisibility(tab < 0 ? View.GONE : View.VISIBLE);
    for (int i = 0; i < TABS.length; i++) {
      TextView t = (TextView) bar.getChildAt(i);
      boolean on = i == tab, news = i == SETTINGS && Updater.fresh != null;
      t.setSelected(on);
      t.setText(news ? "Có bản mới" : TABS[i]);
      t.setTextColor(on || news ? ACC : SOFT);
      t.setCompoundDrawableTintList(android.content.res.ColorStateList.valueOf(on || news ? ACC : SOFT));
    }
  }

  private SharedPreferences prefs() { return ShootService.prefs(this); }

  // ---------- Đồ dùng để vẽ ----------
  private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }

  private GradientDrawable box(int fill, int line) {
    GradientDrawable g = new GradientDrawable();
    g.setColor(fill);
    g.setCornerRadius(dp(12));
    if (line != 0) g.setStroke(dp(1), line);
    return g;
  }

  private <T extends View> T add(ViewGroup to, T v, int top) {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
    p.topMargin = dp(top);
    to.addView(v, p);
    return v;
  }

  private TextView text(String s, float size, int color, boolean bold) {
    TextView t = new TextView(this);
    t.setText(s);
    t.setTextSize(size);
    t.setTextColor(color);
    t.setLineSpacing(0, 1.15f);
    if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
    return t;
  }

  private Button button(String s, boolean main, final Runnable go) {
    Button b = new Button(this);
    b.setText(s);
    b.setAllCaps(false);
    b.setTextSize(17);
    b.setStateListAnimator(null);
    b.setMinHeight(dp(52));
    b.setPadding(dp(16), dp(10), dp(16), dp(10));
    b.setTextColor(main ? 0xff1a0d04 : INK);
    if (main) b.setTypeface(Typeface.DEFAULT_BOLD);
    b.setBackground(new android.graphics.drawable.RippleDrawable(android.content.res.ColorStateList.valueOf(0x40ffffff), box(main ? ACC : CARD, main ? 0 : LINE), null));
    b.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { go.run(); } });
    return b;
  }

  /** Hai nút cạnh nhau; nút bị ẩn thì nút kia chiếm cả hàng. */
  private void pair(Button a, Button b) {
    LinearLayout row = new LinearLayout(this);
    for (Button x : new Button[] {a, b}) {
      LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -1, 1);
      p.setMargins(dp(4), 0, dp(4), 0);
      x.setTextSize(15);
      x.setPadding(dp(8), dp(10), dp(8), dp(10));
      row.addView(x, p);
    }
    row.setPadding(-dp(4), 0, -dp(4), 0);
    add(page, row, 10);
  }

  private EditText field(String label, int type) {
    add(page, text(label, 15, INK, true), 16);
    EditText e = new EditText(this);
    e.setInputType(type);
    e.setTextColor(INK);
    e.setTextSize(17);
    e.setSingleLine(true);
    e.setContentDescription(label);
    e.setBackground(box(0xff0c0b0b, LINE));
    e.setPadding(dp(14), dp(12), dp(14), dp(12));
    return add(page, e, 6);
  }

  private void clear() {
    turn++;
    draw = null;
    back = null;
    top.removeAllViews();
    top.setVisibility(View.GONE);
    foot.removeAllViews();
    foot.setVisibility(View.GONE);
    page.removeAllViews();
    scroll.scrollTo(0, 0);
  }

  private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }

  private interface Ask { JSONObject run() throws Exception; }
  private interface Answer { void run(JSONObject j, String error, int status) throws JSONException; }

  /** Gọi máy chủ ở luồng phụ rồi trả kết quả về màn hình, bỏ qua nếu đã sang màn khác. */
  private void call(final Ask ask, final Answer then) {
    final int mine = turn;
    new Thread() {
      @Override public void run() {
        JSONObject j = null;
        String error = null;
        int status = 0;
        try {
          j = ask.run();
        } catch (Api.Refused e) {
          error = e.getMessage();
          status = e.status;
        } catch (Exception e) {
          error = "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.";
        }
        final JSONObject out = j;
        final String bad = error;
        final int code = status;
        runOnUiThread(new Runnable() {
          @Override public void run() {
            if (mine != turn || isDestroyed()) return;
            try {
              then.run(out, bad, code);
            } catch (JSONException e) {
              toast("Máy chủ trả lời lạ.");
            }
          }
        });
      }
    }.start();
  }

  // ---------- Đăng nhập ----------
  private void loginView(String error) {
    open(-1);
    add(page, text("Chụp máy ảnh, ảnh tự lên web", 26, INK, true), 40);
    add(page, text("Đăng nhập bằng tài khoản của trang ảnh sự kiện (tài khoản chính hoặc nhân viên).", 15, SOFT, false), 8);
    final EditText name = field("Tên đăng nhập", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
    final EditText pw = field("Mật khẩu", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
    final EditText server = field("Địa chỉ trang ảnh", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
    server.setText(prefs().getString("server", SERVER));
    final TextView say = text(error, 15, BAD, false);
    final Button[] go = new Button[1];
    go[0] = button("Đăng nhập", true, new Runnable() {
      @Override public void run() {
        final String base = server.getText().toString().trim().replaceAll("/+(anh/?)?$", "");
        final String who = name.getText().toString().trim(), pass = pw.getText().toString();
        if (!base.startsWith("https://")) {
          say.setText("Địa chỉ trang ảnh phải bắt đầu bằng https://");
          return;
        }
        say.setText("");
        go[0].setEnabled(false);
        call(new Ask() {
          @Override public JSONObject run() throws Exception { return new Api(base, null).post("login", new JSONObject().put("name", who).put("password", pass).put("keep", true)); }
        }, new Answer() {
          @Override public void run(JSONObject j, String bad, int status) throws JSONException {
            go[0].setEnabled(true);
            if (bad != null) {
              say.setText(bad);
              return;
            }
            prefs().edit().putString("server", base).putString("token", j.getString("token")).apply();
            ShootService.signedIn(MainActivity.this);
            if (ShootService.isShooting()) shootAgain();
            else eventsView();
          }
        });
      }
    });
    add(page, go[0], 20);
    add(page, say, 12);
  }

  // ---------- Chọn sự kiện ----------
  private void eventsView() {
    open(EVENTS);
    add(page, text("Sự kiện", 26, INK, true), 8);
    add(page, text("Chọn sự kiện để chụp vào.", 15, SOFT, false), 4);
    // Freelancer chỉ chụp vào sự kiện được giao, máy chủ không cho tạo sự kiện.
    final Button add = add(page, button("Tạo sự kiện mới", true, new Runnable() { @Override public void run() { create(); } }), 16);
    add.setVisibility(prefs().getBoolean("limited", false) ? View.GONE : View.VISIBLE);
    final LinearLayout list = new LinearLayout(this);
    list.setOrientation(LinearLayout.VERTICAL);
    final TextView say = text("Đang tải…", 15, SOFT, false);
    add(page, say, 16);
    add(page, list, 0);
    final TextView left = text("", 15, SOFT, false);
    add(page, left, 12);
    add(page, button("Tải lại danh sách", false, new Runnable() { @Override public void run() { eventsView(); } }), 20);
    draw = new Runnable() {
      @Override public void run() {
        int n = sending(null), hand = ShootService.desk(MainActivity.this).wait.all().size();
        left.setText((n > 0 ? n + " ảnh đang chờ lên web. " : "") + (hand > 0 ? hand + " ảnh chờ bạn chỉnh." : ""));
      }
    };
    draw.run();
    call(new Ask() {
      @Override public JSONObject run() throws Exception { return ShootService.api(MainActivity.this).get("events"); }
    }, new Answer() {
      @Override public void run(JSONObject j, String bad, int status) throws JSONException {
        if (status == 401) {
          loginView(bad);
          return;
        }
        if (bad != null) {
          // Mất mạng vẫn chụp được vào sự kiện mở gần nhất.
          say.setText(bad);
          String last = prefs().getString("last", null);
          if (last != null) row(list, new JSONObject(last));
          return;
        }
        if (!j.optBoolean("owner") && !j.optBoolean("staff")) {
          say.setText("Tài khoản khách chỉ xem được ảnh. Hãy đăng nhập bằng tài khoản chính hoặc nhân viên.");
          return;
        }
        boolean limited = j.optBoolean("limited");
        prefs().edit().putBoolean("owner", j.optBoolean("owner")).putBoolean("limited", limited).apply();
        add.setVisibility(limited ? View.GONE : View.VISIBLE);
        JSONArray all = j.getJSONArray("events");
        int n = 0;
        for (int i = 0; i < all.length(); i++) if (all.getJSONObject(i).optBoolean("up")) {
          row(list, all.getJSONObject(i));
          n++;
        }
        say.setText(n > 0 ? "" : limited ? "Bạn chưa được giao sự kiện nào." : "Chưa có sự kiện nào. Bấm Tạo sự kiện mới.");
        say.setVisibility(n > 0 ? View.GONE : View.VISIBLE);
      }
    });
  }

  private void row(LinearLayout list, final JSONObject e) {
    String name = e.optString("title", "Sự kiện chưa đặt tên");
    boolean on = ShootService.isShooting() && e.optString("id").equals(ShootService.event);
    Button b = button(name + "\n" + e.optInt("count") + " ảnh" + (on ? ", đang chụp" : ""), false, new Runnable() { @Override public void run() { shootView(e, true); } });
    b.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
    add(list, b, 10);
  }

  private void create() {
    final EditText name = new EditText(this);
    name.setHint("Ví dụ: Cưới Lan & Minh 26/12");
    name.setSingleLine(true);
    LinearLayout pad = new LinearLayout(this);
    pad.setOrientation(LinearLayout.VERTICAL);
    pad.setPadding(dp(20), dp(8), dp(20), 0);
    pad.addView(name, new LinearLayout.LayoutParams(-1, -2));
    final android.widget.CheckBox face = new android.widget.CheckBox(this);
    face.setText("Bật tìm ảnh theo khuôn mặt");
    if (prefs().getBoolean("owner", true)) add(pad, face, 8);
    new AlertDialog.Builder(this).setTitle("Tạo sự kiện mới").setView(pad).setNegativeButton("Huỷ", null).setPositiveButton("Tạo", new DialogInterface.OnClickListener() {
      @Override public void onClick(DialogInterface d, int w) {
        final String title = name.getText().toString().trim();
        if (title.isEmpty()) {
          toast("Hãy đặt tên sự kiện.");
          return;
        }
        call(new Ask() {
          @Override public JSONObject run() throws Exception {
            Api a = ShootService.api(MainActivity.this);
            String id = a.post("event", new JSONObject().put("action", "create").put("title", title)).getString("id");
            JSONArray all = a.get("events").getJSONArray("events");
            for (int i = 0; i < all.length(); i++) if (id.equals(all.getJSONObject(i).optString("id"))) return all.getJSONObject(i);
            return new JSONObject().put("id", id).put("title", title);
          }
        }, new Answer() {
          @Override public void run(JSONObject j, String bad, int status) {
            if (bad != null) toast(bad);
            else {
              shootView(j, true);
              // Hộp hỏi khách đã đồng ý chưa hiện sau khi tạo xong.
              if (face.isChecked()) facesOff(j.optString("id"));
            }
          }
        });
      }
    }).show();
  }

  // ---------- Chụp ----------
  private void shootAgain() {
    try {
      shootView(new JSONObject(prefs().getString("last", "{}")), false);
    } catch (JSONException e) {
      eventsView();
    }
  }

  /** `start`: vừa chọn sự kiện nên bắt đầu luôn. Chuyển qua lại giữa các tab thì không tự chụp lại sau khi đã dừng. */
  private void shootView(final JSONObject e, boolean start) {
    final String id = e.optString("id"), title = e.optString("title");
    if (ShootService.isShooting() && !id.equals(ShootService.event)) {
      new AlertDialog.Builder(this).setTitle("Đang chụp vào sự kiện khác").setMessage(ShootService.title + "\n\nBấm Dừng chụp ở sự kiện đó trước khi chuyển.").setPositiveButton("Mở sự kiện đó", new DialogInterface.OnClickListener() {
        @Override public void onClick(DialogInterface d, int w) { shootAgain(); }
      }).setNegativeButton("Huỷ", null).show();
      return;
    }
    open(SHOOT);
    event = e;
    asked = false;
    prefs().edit().putString("last", e.toString()).apply();
    add(page, text(title, 24, INK, true), 8);

    final LinearLayout card = new LinearLayout(this);
    card.setOrientation(LinearLayout.VERTICAL);
    card.setPadding(dp(18), dp(20), dp(18), dp(20));
    final TextView head = add(card, text("", 21, INK, true), 0);
    final TextView say = add(card, text("", 15, SOFT, false), 6);
    LinearLayout nums = new LinearLayout(this);
    final TextView[] num = new TextView[3];
    String[] names = {"đã nhận", "đã lên web", "đang gửi gốc"};
    for (int i = 0; i < 3; i++) {
      LinearLayout col = new LinearLayout(this);
      col.setOrientation(LinearLayout.VERTICAL);
      num[i] = add(col, text("0", 38, INK, true), 0);
      TextView t = add(col, text(names[i], 14, SOFT, false), 0);
      num[i].setGravity(Gravity.CENTER);
      t.setGravity(Gravity.CENTER);
      nums.addView(col, new LinearLayout.LayoutParams(0, -2, 1));
    }
    add(card, nums, 16);
    add(page, card, 16);
    final TextView pace = add(page, text("", 14, SOFT, false), 8);
    final TextView note = add(page, text("", 15, BAD, false), 12);
    final Button allow = add(page, button("Cho phép dùng máy ảnh", true, new Runnable() { @Override public void run() { permit(); } }), 12);
    final Button go = add(page, button("Bắt đầu chụp", true, new Runnable() {
      @Override public void run() { ShootService.start(MainActivity.this, id, title); }
    }), 12);
    final Button desk = add(page, button("", true, new Runnable() { @Override public void run() { waitView(e); } }), 12);
    final Button retry = add(page, button("Thử lại ảnh lỗi", false, new Runnable() { @Override public void run() { ShootService.retry(); } }), 10);
    final Button relog = add(page, button("Đăng nhập lại", true, new Runnable() { @Override public void run() { loginView(""); } }), 10);
    final Button phone = button("Chụp bằng điện thoại", false, new Runnable() { @Override public void run() { phoneShoot(); } });
    final Button phoneOff = button("Ngừng lấy ảnh điện thoại", false, new Runnable() { @Override public void run() { ShootService.stopPhone(); } });
    pair(phone, button("Chọn ảnh có sẵn", false, new Runnable() { @Override public void run() { choose(); } }));
    add(page, phoneOff, 10);
    final boolean linked = link(e).contains("/e/");
    final Button stop = button("Dừng chụp", false, new Runnable() { @Override public void run() { ShootService.stopShooting(); } });
    Button code = button("Mã QR sự kiện", false, new Runnable() { @Override public void run() { eventQr(e); } });
    code.setVisibility(linked ? View.VISIBLE : View.GONE);
    pair(code, stop);
    final GridLayout grid = new GridLayout(this);
    grid.setColumnCount(3);
    add(page, grid, 12);

    draw = new Runnable() {
      private ShootService.Pic top;
      private int shown = -1;
      @Override public void run() {
        synchronized (ShootService.class) {
          boolean on = ShootService.isShooting();
          boolean same = id.equals(ShootService.event);
          ShootService.State s = on ? ShootService.state : ShootService.State.IDLE;
          int line = LINE;
          switch (s) {
            case READY:
              head.setText("Đã nối " + ShootService.model);
              say.setText("Cứ chụp trên máy ảnh, từng tấm tự lên web. Tắt màn hình hoặc mở app khác vẫn chạy.");
              line = GOOD;
              break;
            case CONNECTING:
              head.setText("Đang kết nối máy ảnh…");
              say.setText("");
              break;
            case NEED_PERMISSION:
              head.setText("Cần quyền dùng máy ảnh");
              say.setText("Bấm nút bên dưới, rồi chọn OK khi điện thoại hỏi.");
              if (!asked) {
                asked = true;
                permit();
              }
              break;
            case ERROR:
              head.setText("Chưa nối được máy ảnh");
              say.setText(ShootService.message);
              line = BAD;
              break;
            case WAITING:
              if (ShootService.phone) {
                head.setText("Đang chụp bằng điện thoại");
                say.setText("Ảnh mới chụp trong app Camera " + (ShootService.mode(MainActivity.this) == Desk.EACH ? "vào Chờ chỉnh, " : "tự lên album này, ") + "kể cả ảnh không liên quan. Chụp xong hãy bấm Ngừng lấy ảnh điện thoại.");
                line = GOOD;
                break;
              }
              head.setText("Đang chờ máy ảnh");
              say.setText("Cắm cáp Type-C từ máy ảnh vào điện thoại. Lần đầu thì xem Cách đặt máy ảnh trong tab Cài đặt. Ảnh chụp lúc chưa nối chỉ nằm trên thẻ nhớ.");
              break;
            default:
              head.setText("Chưa bắt đầu");
              say.setText("Bấm Bắt đầu chụp rồi cắm máy ảnh vào điện thoại.");
          }
          card.setBackground(box(CARD, line));
          allow.setVisibility(s == ShootService.State.NEED_PERMISSION ? View.VISIBLE : View.GONE);
          go.setVisibility(on ? View.GONE : View.VISIBLE);
          stop.setVisibility(on ? View.VISIBLE : View.GONE);
          phoneOff.setVisibility(on && ShootService.phone ? View.VISIBLE : View.GONE);
          phone.setText(on && ShootService.phone ? "Mở camera" : "Chụp bằng điện thoại");
          int wait = sending(id), hand = waiting(id).size();
          desk.setVisibility(hand > 0 ? View.VISIBLE : View.GONE);
          desk.setText("Chờ chỉnh: " + hand + " ảnh");
          int sent = same ? ShootService.sent : 0;
          num[0].setText(String.valueOf(Math.max(same ? ShootService.got : 0, Math.max(sent, wait + hand))));
          num[1].setText(String.valueOf(sent));
          num[2].setText(String.valueOf(wait));
          long speed = wait > 0 ? ShootService.speed() : 0;
          pace.setVisibility(wait > 0 ? View.VISIBLE : View.GONE);
          pace.setText(speed > 0 ? "Mạng đang gửi khoảng " + String.format(java.util.Locale.ROOT, "%.1f", speed / 1e6).replace('.', ',') + " MB mỗi giây." : "Đang gửi ảnh…");
          Map<String, String> bad = ShootService.bad();
          List<String> say = new ArrayList<String>();
          if (s == ShootService.State.READY && !ShootService.message.isEmpty()) say.add(ShootService.message);
          if (same && s != ShootService.State.WAITING && ShootService.phone) say.add("Đang lấy cả ảnh chụp bằng điện thoại.");
          if (ShootService.picking > 0) say.add("Đang chép " + ShootService.picking + " ảnh từ điện thoại…");
          if (ShootService.pickFailed > 0) say.add(ShootService.pickFailed + " ảnh trong điện thoại không lấy được: " + ShootService.pickError);
          if (same && ShootService.unedited > 0) say.add(ShootService.unedited + " ảnh không chỉnh được nên đã gửi như lúc chụp.");
          if (same && ShootService.trashed > 0) say.add(ShootService.trashed + " ảnh đã bị xoá khỏi album trước đó nên không lên lại. Tài khoản chính lấy lại được trong Thùng rác, ở tab Ảnh.");
          if (ShootService.login) say.add("Phiên đăng nhập đã hết. Ảnh vẫn được giữ trong điện thoại, đăng nhập lại thì tự lên tiếp.");
          else if (wait > 0 && ShootService.trouble != null) say.add(ShootService.trouble);
          if (!bad.isEmpty()) say.add(bad.size() + " ảnh không lên được: " + bad.values().iterator().next());
          if (same && ShootService.skipped > 0) say.add("Đã bỏ qua " + ShootService.skipped + " file RAW hoặc HEIF. App chỉ gửi JPEG: hãy đặt máy ảnh chụp JPEG hoặc RAW+JPEG.");
          note.setText(android.text.TextUtils.join("\n", say));
          note.setVisibility(say.isEmpty() ? View.GONE : View.VISIBLE);
          retry.setVisibility(bad.isEmpty() ? View.GONE : View.VISIBLE);
          relog.setVisibility(ShootService.login ? View.VISIBLE : View.GONE);
          List<ShootService.Pic> all = same ? ShootService.recent : new ArrayList<ShootService.Pic>();
          ShootService.Pic first = all.isEmpty() ? null : all.get(0);
          if (first == top && shown == all.size()) return;
          top = first;
          shown = all.size();
          grid.removeAllViews();
          int side = (getResources().getDisplayMetrics().widthPixels - dp(40)) / 3;
          for (final ShootService.Pic x : all) {
            ImageView v = tile(grid, side, x.name);
            v.setImageBitmap(x.image);
            if (linked) v.setOnClickListener(new View.OnClickListener() {
              @Override public void onClick(View w) { photo(e, x.id, x.image, null); }
            });
          }
        }
      }
    };
    draw.run();
    if (start && !ShootService.isShooting()) ShootService.start(this, id, title);
  }

  /** Số ảnh app còn phải chỉnh và gửi, của một sự kiện hoặc tất cả khi null. */
  private int sending(String event) {
    Desk d = ShootService.desk(this);
    int n = 0;
    for (Store s : new Store[] {d.out, d.auto}) for (Store.Shot x : s.all()) if (event == null || x.event.equals(event)) n++;
    return n;
  }

  // ---------- Chỉnh ảnh sau khi chụp ----------
  private static final String[] MODES = {"Tắt", "Tự chỉnh mọi ảnh", "Xem và chỉnh từng tấm"};

  private void modes() {
    new AlertDialog.Builder(this).setTitle("Chỉnh ảnh sau khi chụp").setSingleChoiceItems(MODES, ShootService.mode(this), new DialogInterface.OnClickListener() {
      @Override public void onClick(DialogInterface d, int i) {
        prefs().edit().putInt("chinh", i).apply();
        d.dismiss();
        settingsView();
        if (i == Desk.AUTO) editView(null, null);
        toast(i == Desk.OFF ? "Ảnh mới gửi lên như lúc chụp." : i == Desk.AUTO ? "Đặt mức chỉnh, từ giờ ảnh mới tự được chỉnh rồi gửi lên." : "Ảnh mới sẽ nằm ở Chờ chỉnh trong tab Chụp, chưa lên web tới khi bạn gửi.");
      }
    }).setNegativeButton("Đóng", null).show();
  }

  /** Ảnh chờ người dùng chỉnh trong một sự kiện, cũ trước. */
  private List<Store.Shot> waiting(String event) {
    List<Store.Shot> out = new ArrayList<Store.Shot>();
    for (Store.Shot s : ShootService.desk(this).wait.all()) if (s.event.equals(event)) out.add(s);
    return out;
  }

  private void waitView(final JSONObject e) {
    open(SHOOT);
    back = new Runnable() { @Override public void run() { shootView(e, false); } };
    add(page, text("Chờ chỉnh", 24, INK, true), 8);
    final TextView say = add(page, text("", 15, SOFT, false), 6);
    final GridLayout grid = new GridLayout(this);
    grid.setColumnCount(3);
    add(page, grid, 12);
    add(page, button("Quay lại", false, back), 12);
    draw = new Runnable() {
      private String shown = "";
      @Override public void run() {
        List<Store.Shot> all = waiting(e.optString("id"));
        StringBuilder key = new StringBuilder();
        for (Store.Shot s : all) key.append(s.file.getName()).append('/');
        if (key.toString().equals(shown) && !all.isEmpty()) return;
        shown = key.toString();
        say.setText(all.isEmpty() ? "Không còn ảnh nào chờ chỉnh." : all.size() + " ảnh chưa lên web. Bấm vào ảnh để chỉnh rồi gửi." + (all.size() > 60 ? " Màn này chỉ hiện 60 ảnh mới nhất." : ""));
        grid.removeAllViews();
        for (int i = all.size() - 1; i >= Math.max(0, all.size() - 60); i--) {
          final Store.Shot s = all.get(i);
          final ImageView v = tile(grid, side(), s.name);
          v.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View w) { editView(e, s); } });
          small(v, s.file, 360);
        }
      }
    };
    draw.run();
  }

  /** Đọc ảnh trong máy ở luồng phụ rồi đặt vào ô. */
  private void small(final ImageView to, final java.io.File f, final int size) {
    final int mine = turn;
    loader.execute(new Runnable() {
      @Override public void run() {
        if (mine != turn) return;
        try {
          final Bitmap b = Images.open(f, size);
          runOnUiThread(new Runnable() { @Override public void run() { if (mine == turn) to.setImageBitmap(b); } });
        } catch (RuntimeException | OutOfMemoryError x) {
          // Ảnh vừa được gửi đi, hoặc file hỏng.
        }
      }
    });
  }

  /** Ảnh xem thử của màn chỉnh. Các số liệu ảnh chỉ đổi ở luồng vẽ. */
  private static final class Proof {
    Tune t;
    ImageView view;
    TextView say;
    int[] pixels;
    int w, h;
    Bitmap original;
    List<Face> faces;
    boolean blind, running, again;
  }

  /** Chỉnh một ảnh, hoặc đặt mức chung khi `shot` là null. */
  private void editView(final JSONObject e, final Store.Shot shot) {
    open(shot == null ? SETTINGS : SHOOT);
    final boolean common = shot == null;
    back = new Runnable() {
      @Override public void run() {
        if (common) settingsView();
        else waitView(e);
      }
    };
    final Proof p = new Proof();
    p.t = ShootService.tune(this);
    final int many = common ? 0 : waiting(shot.event).size();
    top.setVisibility(View.VISIBLE);
    add(top, text(common ? "Mức chỉnh cho mọi ảnh" : "Chỉnh ảnh", 20, INK, true), 0);
    p.view = new ImageView(this);
    p.view.setScaleType(ImageView.ScaleType.FIT_CENTER);
    p.view.setContentDescription("Ảnh xem thử");
    p.view.setBackgroundColor(CARD);
    LinearLayout.LayoutParams box = new LinearLayout.LayoutParams(-1, getResources().getDisplayMetrics().heightPixels * 34 / 100);
    box.topMargin = dp(10);
    top.addView(p.view, box);
    p.say = add(top, text("Đang mở ảnh…", 14, SOFT, false), 6);
    final Button compare = button("Giữ để xem ảnh gốc", false, new Runnable() { @Override public void run() { } });
    compare.setOnTouchListener(new View.OnTouchListener() {
      @Override public boolean onTouch(View v, android.view.MotionEvent m) {
        if (m.getAction() == android.view.MotionEvent.ACTION_DOWN && p.original != null) p.view.setImageBitmap(p.original);
        if (m.getAction() == android.view.MotionEvent.ACTION_UP || m.getAction() == android.view.MotionEvent.ACTION_CANCEL) render(p);
        return false;
      }
    });
    final List<Runnable> sync = new ArrayList<Runnable>();
    slider(p, sync, "Sáng / tối", -100, 100, 5, new Level() {
      @Override public int get() { return p.t.light; }
      @Override public void set(int v) { p.t.light = v; }
    });
    slider(p, sync, "Ấm / lạnh", -100, 100, 5, new Level() {
      @Override public int get() { return p.t.warm; }
      @Override public void set(int v) { p.t.warm = v; }
    });
    slider(p, sync, "Mịn da", 0, 10, 1, new Level() {
      @Override public int get() { return p.t.smooth; }
      @Override public void set(int v) { p.t.smooth = v; }
    });
    slider(p, sync, "Son môi", 0, 100, 5, new Level() {
      @Override public int get() { return p.t.lips; }
      @Override public void set(int v) { p.t.lips = v; }
    });
    slider(p, sync, "Má hồng", 0, 100, 5, new Level() {
      @Override public int get() { return p.t.blush; }
      @Override public void set(int v) { p.t.blush = v; }
    });
    LinearLayout shades = new LinearLayout(this);
    for (int i = 0; i < Tune.SHADES.length; i++) {
      final int mine = i;
      final Button b = button(Tune.SHADE_NAMES[i], false, new Runnable() {
        @Override public void run() {
          p.t.shade = mine;
          for (Runnable r : sync) r.run();
          render(p);
        }
      });
      b.setTextSize(15);
      LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(0, -2, 1);
      at.setMargins(dp(3), 0, dp(3), 0);
      shades.addView(b, at);
      sync.add(new Runnable() {
        @Override public void run() {
          b.setBackground(box(0xff000000 | Tune.LIP[mine], p.t.shade == mine ? INK : 0));
          b.setText((p.t.shade == mine ? "✓ " : "") + Tune.SHADE_NAMES[mine]);
        }
      });
    }
    add(page, shades, 10);
    add(page, text(common ? "Tự chỉnh thì mọi người trong ảnh đều được trang điểm. Muốn chọn từng người, dùng Xem và chỉnh từng tấm." : "Chạm vào một mặt trong ảnh để không trang điểm người đó.", 14, SOFT, false), 10);
    add(top, compare, 6);
    add(page, button("Về ảnh gốc", false, new Runnable() {
      @Override public void run() {
        p.t = new Tune();
        for (Runnable r : sync) r.run();
        render(p);
      }
    }), 10);
    for (Runnable r : sync) r.run();

    foot.setVisibility(View.VISIBLE);
    if (common) {
      add(page, button("Chọn ảnh khác để xem thử", false, new Runnable() { @Override public void run() { pickOne(); } }), 10);
      foot.addView(button("Lưu mức này", true, new Runnable() {
        @Override public void run() {
          prefs().edit().putString("muc", p.t.write()).apply();
          settingsView();
          toast("Đã lưu mức chỉnh.");
        }
      }), new LinearLayout.LayoutParams(-1, -2));
    } else {
      if (many > 1) add(page, button("Gửi cả " + many + " ảnh với mức này", false, new Runnable() { @Override public void run() { sendEdited(e, waiting(shot.event), p.t, null); } }), 10);
      add(page, button("Bỏ ảnh này", false, new Runnable() {
        @Override public void run() {
          new AlertDialog.Builder(MainActivity.this).setTitle("Bỏ ảnh này?").setMessage("Ảnh sẽ không lên web. Ảnh trên thẻ nhớ máy ảnh hoặc trong thư viện điện thoại không bị xoá.").setNegativeButton("Huỷ", null).setPositiveButton("Bỏ ảnh", new DialogInterface.OnClickListener() {
            @Override public void onClick(DialogInterface d, int w) {
              ShootService.desk(MainActivity.this).drop(shot);
              nextEdit(e);
            }
          }).show();
        }
      }), 10).setTextColor(BAD);
      foot.addView(button("Gửi lên web", true, new Runnable() { @Override public void run() { sendEdited(e, java.util.Collections.singletonList(shot), p.t, p.t.skip); } }), new LinearLayout.LayoutParams(-1, -2));
      p.view.setOnTouchListener(new View.OnTouchListener() {
        @Override public boolean onTouch(View v, android.view.MotionEvent m) {
          if (m.getAction() == android.view.MotionEvent.ACTION_UP) toggle(p, m.getX(), m.getY());
          return true;
        }
      });
    }

    final java.io.File file = common ? Images.sample(this) : shot.file;
    final int mine = turn;
    painter.execute(new Runnable() {
      @Override public void run() {
        if (mine != turn) return;
        try {
          if (common && !file.exists()) copy(getAssets().open("mau.jpg"), file);
          Bitmap big = Images.open(file, FaceFinder.SIDE);
          FaceFinder f = TfNet.finder(MainActivity.this);
          p.blind = f == null;
          final Bitmap b = Bitmap.createScaledBitmap(big, Math.max(1, big.getWidth() * 5 / 8), Math.max(1, big.getHeight() * 5 / 8), true);
          p.w = b.getWidth();
          p.h = b.getHeight();
          p.pixels = new int[p.w * p.h];
          b.getPixels(p.pixels, 0, p.w, 0, 0, p.w, p.h);
          p.original = b;
          runOnUiThread(new Runnable() { @Override public void run() { if (mine == turn) render(p); } });
          p.faces = f == null ? new ArrayList<Face>() : Images.faces(f, big);
          runOnUiThread(new Runnable() { @Override public void run() { if (mine == turn) render(p); } });
        } catch (java.io.IOException | RuntimeException | OutOfMemoryError x) {
          ShootService.log.add("xem thử: " + x);
          runOnUiThread(new Runnable() { @Override public void run() { if (mine == turn) p.say.setText("Không mở được ảnh này để xem thử."); } });
        }
      }
    });
  }

  private interface Level {
    int get();
    void set(int v);
  }

  private void slider(final Proof p, List<Runnable> sync, final String name, final int lo, int hi, final int step, final Level level) {
    final TextView t = add(page, text(name, 15, INK, false), 10);
    final android.widget.SeekBar s = new android.widget.SeekBar(this);
    s.setMax((hi - lo) / step);
    s.setContentDescription(name);
    s.setProgressTintList(android.content.res.ColorStateList.valueOf(ACC));
    s.setThumbTintList(android.content.res.ColorStateList.valueOf(ACC));
    add(page, s, 2);
    final Runnable show = new Runnable() {
      @Override public void run() {
        int v = level.get();
        t.setText(name + ": " + (lo < 0 && v > 0 ? "+" : "") + v);
        s.setProgress((v - lo) / step);
      }
    };
    s.setOnSeekBarChangeListener(new android.widget.SeekBar.OnSeekBarChangeListener() {
      @Override public void onProgressChanged(android.widget.SeekBar b, int v, boolean user) {
        if (!user) return;
        level.set(lo + v * step);
        show.run();
        render(p);
      }
      @Override public void onStartTrackingTouch(android.widget.SeekBar b) { }
      @Override public void onStopTrackingTouch(android.widget.SeekBar b) { }
    });
    sync.add(show);
  }

  /** Vẽ lại ảnh xem thử. Kéo nhanh hơn máy vẽ kịp thì bỏ các mức ở giữa. */
  private void render(final Proof p) {
    if (p.pixels == null) return;
    if (p.running) {
      p.again = true;
      return;
    }
    p.running = true;
    p.again = false;
    final int mine = turn;
    final Tune t = Tune.read(p.t.write());
    final List<Face> faces = p.faces;
    p.say.setText(!t.makeup() ? "Kéo các thanh bên dưới, ảnh đổi theo ngay." : p.blind ? "Điện thoại này chưa nhận được khuôn mặt nên chưa trang điểm được. Các mục khác vẫn dùng được." : faces == null ? "Đang tìm khuôn mặt…" : faces.isEmpty() ? "Không thấy khuôn mặt nào trong ảnh này để trang điểm." : "Trang điểm " + t.chosen(faces).size() + " người trong ảnh.");
    painter.execute(new Runnable() {
      @Override public void run() {
        Bitmap b = null;
        try {
          Retouch.Memory m = new Retouch.Memory(p.pixels.clone(), p.w, p.h);
          Retouch.apply(m, t, faces == null ? new ArrayList<Face>() : t.chosen(faces));
          b = Bitmap.createBitmap(m.data, p.w, p.h, Bitmap.Config.ARGB_8888);
        } catch (RuntimeException | OutOfMemoryError x) {
          ShootService.log.add("xem thử: " + x);
        }
        final Bitmap out = b;
        runOnUiThread(new Runnable() {
          @Override public void run() {
            p.running = false;
            if (mine != turn) return;
            if (out != null) p.view.setImageBitmap(out);
            if (p.again) render(p);
          }
        });
      }
    });
  }

  /** Chạm vào một mặt: bỏ hoặc bật lại trang điểm cho người đó. */
  private void toggle(Proof p, float x, float y) {
    if (p.faces == null || p.faces.isEmpty() || !p.t.makeup()) return;
    float k = Math.min(p.view.getWidth() / (float) p.w, p.view.getHeight() / (float) p.h);
    double a = (x - (p.view.getWidth() - p.w * k) / 2) / (p.w * k), b = (y - (p.view.getHeight() - p.h * k) / 2) / (p.h * k);
    for (Face f : p.faces) {
      double[] q = f.box();
      if (a < q[0] || a > q[0] + q[2] || b < q[1] || b > q[1] + q[3]) continue;
      boolean was = p.t.skips(f);
      double[] skip = new double[p.t.skip.length + 2];
      int n = 0;
      for (int i = 0; i + 1 < p.t.skip.length; i += 2) {
        double u = p.t.skip[i], v = p.t.skip[i + 1];
        if (u > q[0] && u < q[0] + q[2] && v > q[1] && v < q[1] + q[3]) continue;
        skip[n++] = u;
        skip[n++] = v;
      }
      if (!was) {
        skip[n++] = q[0] + q[2] / 2;
        skip[n++] = q[1] + q[3] / 2;
      }
      p.t.skip = java.util.Arrays.copyOf(skip, n);
      toast(was ? "Trang điểm lại người này." : "Không trang điểm người này.");
      render(p);
      return;
    }
  }

  /** Giao ảnh đã chọn mức cho luồng chỉnh. `skip` chỉ có nghĩa với đúng ảnh đang xem. */
  private void sendEdited(final JSONObject e, final List<Store.Shot> all, Tune t, double[] skip) {
    final Tune common = Tune.read(t.write());
    common.skip = new double[0];
    prefs().edit().putString("muc", common.write()).apply();
    if (skip != null) common.skip = skip;
    final String level = common.write();
    final int mine = turn;
    new Thread() {
      @Override public void run() {
        int bad = 0;
        Desk desk = ShootService.desk(MainActivity.this);
        for (Store.Shot s : all) {
          try {
            desk.send(s, level);
          } catch (java.io.IOException x) {
            ShootService.log.add("gửi ảnh đã chỉnh: " + x);
            bad++;
          }
        }
        final int left = bad;
        runOnUiThread(new Runnable() {
          @Override public void run() {
            ShootService.edit(MainActivity.this);
            if (left > 0) toast(left + " ảnh chưa gửi được, vẫn nằm ở Chờ chỉnh. Kiểm tra chỗ trống của điện thoại.");
            if (mine == turn && !isDestroyed()) nextEdit(e);
          }
        });
      }
    }.start();
  }

  /** Mở ảnh chờ kế tiếp, mới nhất trước; hết thì về tab Chụp. */
  private void nextEdit(JSONObject e) {
    List<Store.Shot> all = waiting(e.optString("id"));
    if (all.isEmpty()) shootView(e, false);
    else editView(e, all.get(all.size() - 1));
  }

  private void pickOne() {
    try {
      startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE), SAMPLE);
    } catch (ActivityNotFoundException x) {
      toast("Điện thoại này không có app để chọn ảnh.");
    }
  }

  private static void copy(java.io.InputStream in, java.io.File to) throws java.io.IOException {
    java.io.File temp = new java.io.File(to.getPath() + ".chep");
    try {
      java.io.OutputStream out = Store.synced(temp);
      try {
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
      } finally {
        out.close();
      }
    } finally {
      in.close();
    }
    if (!temp.renameTo(to)) throw new java.io.IOException("Không cất được ảnh xem thử.");
  }

  private void useSample(final Uri from) {
    new Thread() {
      @Override public void run() {
        boolean ok = false;
        java.io.File temp = new java.io.File(getCacheDir(), "mau");
        try {
          copy(getContentResolver().openInputStream(from), temp);
          Images.sample(MainActivity.this).delete();
          new Images().sample(MainActivity.this, temp);
          ok = true;
        } catch (java.io.IOException | RuntimeException | OutOfMemoryError x) {
          ShootService.log.add("ảnh xem thử: " + x);
        } finally {
          temp.delete();
        }
        final boolean good = ok;
        runOnUiThread(new Runnable() {
          @Override public void run() {
            if (isDestroyed()) return;
            if (good) editView(null, null);
            else toast("Không mở được ảnh này.");
          }
        });
      }
    }.start();
  }

  // ---------- Cỡ ảnh gửi lên ----------
  private static final int[] SIDES = {0, 4000, 3000, 2048};

  private static String sizeName(int side) { return side == 0 ? "Gốc" : String.valueOf(side); }

  private void sizes() {
    String[] names = {"Ảnh gốc, giữ nguyên chất lượng", "Cạnh dài 4000, in đẹp tới khổ A3", "Cạnh dài 3000, in đẹp tới khổ A4", "Cạnh dài 2048, chỉ để xem và đăng mạng"};
    int at = 0;
    for (int i = 0; i < SIDES.length; i++) if (SIDES[i] == prefs().getInt("side", 0)) at = i;
    new AlertDialog.Builder(this).setTitle("Cỡ ảnh gửi lên web").setSingleChoiceItems(names, at, new DialogInterface.OnClickListener() {
      @Override public void onClick(DialogInterface d, int i) {
        ShootService.side(MainActivity.this, SIDES[i]);
        settingsView();
        d.dismiss();
        toast(i == 0 ? "Gửi ảnh gốc." : "Từ giờ ảnh gửi lên có cạnh dài " + SIDES[i] + ". Ảnh trên máy vẫn giữ nguyên.");
      }
    }).setNegativeButton("Đóng", null).show();
  }

  // ---------- Tìm ảnh theo khuôn mặt ----------
  private void faces(final JSONObject e) {
    final String id = e.optString("id");
    call(new Ask() {
      // Bỏ qua mọi ảnh, chỉ lấy trạng thái.
      @Override public JSONObject run() throws Exception { return ShootService.api(MainActivity.this).post("shots", new JSONObject().put("event", id).put("skip", 1000000000)).getJSONObject("faces"); }
    }, new Answer() {
      @Override public void run(JSONObject f, String bad, int status) {
        if (bad != null) {
          toast(bad);
          return;
        }
        boolean owner = prefs().getBoolean("owner", true);
        if (f.optBoolean("on")) facesOn(e, f, owner);
        else if (owner) facesOff(id);
        else new AlertDialog.Builder(MainActivity.this).setTitle("Tìm ảnh theo khuôn mặt đang tắt").setMessage("Chỉ tài khoản chính bật được phần này.").setPositiveButton("Đóng", null).show();
      }
    });
  }

  private void facesOn(final JSONObject e, JSONObject f, boolean owner) {
    int done = f.optInt("done"), total = f.optInt("total");
    String until = new java.text.SimpleDateFormat("dd/MM/yyyy", java.util.Locale.ROOT).format(new java.util.Date(f.optLong("until")));
    String trouble = f.optString("trouble");
    AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle("Tìm ảnh theo khuôn mặt đang bật")
      .setMessage((done < total ? "Đã quét " + done + "/" + total + " ảnh, tự chạy tiếp." : "Đã quét xong " + total + " ảnh. Có ảnh mới thì tự quét thêm.") + " Khách quét mã, gửi một ảnh selfie là thấy các ảnh có mặt mình.\n\nDữ liệu khuôn mặt tự xoá ngày " + until + "." + (owner && !trouble.isEmpty() ? "\n\n" + trouble : ""))
      .setPositiveButton("Mã QR tìm ảnh", new DialogInterface.OnClickListener() {
        @Override public void onClick(DialogInterface d, int w) { qr(e.optString("title"), "Quét mã, gửi selfie để tìm ảnh của bạn", link(e) + "#mat", null, null); }
      }).setNeutralButton("Đóng", null);
    if (owner) b.setNegativeButton("Tắt", new DialogInterface.OnClickListener() {
      @Override public void onClick(DialogInterface d, int w) {
        new AlertDialog.Builder(MainActivity.this).setTitle("Tắt tìm theo khuôn mặt?").setMessage("Dữ liệu khuôn mặt của sự kiện này sẽ bị xoá ngay. Ảnh vẫn còn nguyên.").setNegativeButton("Huỷ", null).setPositiveButton("Tắt và xoá dữ liệu", new DialogInterface.OnClickListener() {
          @Override public void onClick(DialogInterface x, int y) { turnFaces(e.optString("id"), false); }
        }).show();
      }
    });
    b.show();
  }

  /** Dữ liệu khuôn mặt là dữ liệu nhạy cảm: phải xác nhận khách đã đồng ý thì mới bật được, như trên trang ảnh. */
  private void facesOff(final String id) {
    final android.widget.CheckBox yes = new android.widget.CheckBox(this);
    yes.setText("Khách trong ảnh đã được báo và đồng ý, trẻ em thì cha mẹ đồng ý.");
    LinearLayout pad = new LinearLayout(this);
    pad.setPadding(dp(20), dp(12), dp(20), 0);
    pad.addView(yes, new LinearLayout.LayoutParams(-1, -2));
    final AlertDialog d = new AlertDialog.Builder(this).setTitle("Bật tìm ảnh theo khuôn mặt")
      .setMessage("Máy chủ sẽ quét khuôn mặt của mọi người trong ảnh của sự kiện này. Đây là dữ liệu cá nhân nhạy cảm, pháp luật yêu cầu người trong ảnh phải được báo và đồng ý.\n\nẢnh được quét ngay trên NAS, không gửi ra ngoài. Dữ liệu khuôn mặt mất khi bạn xoá ảnh, tắt phần này, hoặc sau 30 ngày.")
      .setView(pad).setNegativeButton("Huỷ", null).setPositiveButton("Bật và quét ảnh", new DialogInterface.OnClickListener() {
        @Override public void onClick(DialogInterface x, int w) { turnFaces(id, true); }
      }).show();
    d.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
    yes.setOnCheckedChangeListener(new android.widget.CompoundButton.OnCheckedChangeListener() {
      @Override public void onCheckedChanged(android.widget.CompoundButton c, boolean on) { d.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(on); }
    });
  }

  private void turnFaces(final String id, final boolean on) {
    call(new Ask() {
      @Override public JSONObject run() throws Exception { return ShootService.api(MainActivity.this).post("faces", new JSONObject().put("event", id).put("on", on).put("agreed", on)); }
    }, new Answer() {
      @Override public void run(JSONObject j, String bad, int status) { toast(bad != null ? bad : on ? "Đã bật tìm theo khuôn mặt." : "Đã tắt và xoá dữ liệu khuôn mặt."); }
    });
  }

  private ImageView tile(GridLayout grid, int side, String name) {
    ImageView v = new ImageView(this);
    v.setContentDescription(name);
    v.setScaleType(ImageView.ScaleType.CENTER_CROP);
    v.setBackgroundColor(CARD);
    GridLayout.LayoutParams p = new GridLayout.LayoutParams();
    p.width = side - dp(6);
    p.height = (side - dp(6)) * 2 / 3;
    p.setMargins(dp(3), dp(3), dp(3), dp(3));
    grid.addView(v, p);
    return v;
  }

  // ---------- Ảnh trong điện thoại ----------
  private void choose() {
    Intent i;
    if (Build.VERSION.SDK_INT >= 33) i = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*").putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit());
    else i = new Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
    try {
      startActivityForResult(i, PICK);
    } catch (ActivityNotFoundException x) {
      toast("Điện thoại này không có app để chọn ảnh.");
    }
  }

  @Override protected void onActivityResult(int ask, int result, Intent data) {
    if (ask == SAMPLE && result == RESULT_OK && data != null && data.getData() != null) useSample(data.getData());
    if (ask != PICK || result != RESULT_OK || data == null) return;
    List<Uri> all = new ArrayList<Uri>();
    ClipData c = data.getClipData();
    if (c != null) for (int i = 0; i < c.getItemCount(); i++) all.add(c.getItemAt(i).getUri());
    else if (data.getData() != null) all.add(data.getData());
    // Màn hình có thể vừa được tạo lại khi quay về từ app chọn ảnh.
    JSONObject e = here();
    if (all.isEmpty() || e == null) return;
    ShootService.pick(this, e.optString("id"), e.optString("title"), all);
  }

  /** Sự kiện đang mở, hoặc sự kiện mở gần nhất. */
  private JSONObject here() {
    if (event != null) return event;
    try {
      return new JSONObject(prefs().getString("last", ""));
    } catch (JSONException x) {
      return null;
    }
  }

  private static String photosPermission() { return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_IMAGES : Manifest.permission.READ_EXTERNAL_STORAGE; }

  private void phoneShoot() {
    if (checkSelfPermission(photosPermission()) != 0) {
      requestPermissions(new String[] {photosPermission()}, ASK_PHOTOS);
      return;
    }
    JSONObject e = here();
    if (e == null) return;
    if (!ShootService.phone) ShootService.startPhone(this, e.optString("id"), e.optString("title"));
    try {
      startActivity(new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA));
    } catch (ActivityNotFoundException x) {
      toast("Không tự mở được camera. Bạn mở app Camera của điện thoại rồi chụp, ảnh vẫn tự lên.");
    }
  }

  @Override public void onRequestPermissionsResult(int ask, String[] names, int[] results) {
    if (ask != ASK_PHOTOS) return;
    if (checkSelfPermission(photosPermission()) == 0) {
      phoneShoot();
      return;
    }
    new AlertDialog.Builder(this).setTitle("Cần quyền xem tất cả ảnh").setMessage("App cần thấy ảnh bạn vừa chụp để đưa lên web. Hãy chọn Cho phép tất cả, không chọn từng ảnh.").setNegativeButton("Để sau", null).setPositiveButton("Mở cài đặt", new DialogInterface.OnClickListener() {
      @Override public void onClick(DialogInterface d, int w) { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); }
    }).show();
  }

  // ---------- Ảnh trong album ----------
  private static final class Album {
    JSONObject event;
    GridLayout grid;
    TextView say;
    Button more;
    int total;
    final java.util.Set<String> shown = new java.util.HashSet<String>();
    /** Ảnh đang chọn để xoá, theo mã ảnh; null khi không ở chế độ chọn. */
    Map<String, ImageView> chosen;
  }

  private void albumView(final JSONObject e) {
    open(PHOTOS);
    event = e;
    final Album a = new Album();
    a.event = e;
    add(page, text(e.optString("title"), 24, INK, true), 8);
    a.say = add(page, text("Đang tải…", 15, SOFT, false), 6);
    Button code = button("Mã QR sự kiện", false, new Runnable() { @Override public void run() { eventQr(e); } });
    code.setVisibility(link(e).contains("/e/") ? View.VISIBLE : View.GONE);
    pair(code, button("Tìm theo khuôn mặt", false, new Runnable() { @Override public void run() { faces(e); } }));
    Button bin = button("Thùng rác", false, new Runnable() { @Override public void run() { trashView(e); } });
    // Máy chủ chỉ cho tài khoản chính xem Thùng rác.
    bin.setVisibility(prefs().getBoolean("owner", true) ? View.VISIBLE : View.GONE);
    pair(button("Chọn ảnh để xoá", false, new Runnable() {
      @Override public void run() {
        if (a.chosen == null) a.chosen = new java.util.LinkedHashMap<String, ImageView>();
        paintChosen(a);
      }
    }), bin);
    a.grid = new GridLayout(this);
    a.grid.setColumnCount(3);
    add(page, a.grid, 12);
    a.more = button("Xem thêm ảnh", false, new Runnable() { @Override public void run() { load(a); } });
    a.more.setVisibility(View.GONE);
    add(page, a.more, 12);
    load(a);
  }

  private void load(final Album a) {
    // Ảnh mới lên trong lúc xem đẩy ảnh cũ lùi lại: hỏi theo số ảnh đang có rồi bỏ ảnh trùng.
    final int from = a.shown.size();
    a.more.setEnabled(false);
    call(new Ask() {
      @Override public JSONObject run() throws Exception { return ShootService.api(MainActivity.this).post("shots", new JSONObject().put("event", a.event.optString("id")).put("skip", from)); }
    }, new Answer() {
      @Override public void run(JSONObject j, String bad, int status) throws JSONException {
        a.more.setEnabled(true);
        if (bad != null) {
          a.say.setText(bad);
          a.more.setVisibility(View.VISIBLE);
          return;
        }
        JSONArray all = j.getJSONArray("items");
        a.total = j.getInt("total");
        for (int i = 0; i < all.length(); i++) {
          final String id = all.getJSONObject(i).getString("id");
          if (!a.shown.add(id)) continue;
          final ImageView v = tile(a.grid, side(), all.getJSONObject(i).optString("name", "Ảnh"));
          picture(v, "/a/" + id + "/" + all.getJSONObject(i).getString("pic"), false);
          v.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View w) {
              if (a.chosen != null) choose(a, id, v);
              else photo(a.event, id, (Bitmap) v.getTag(), new Runnable() { @Override public void run() { gone(a, id, v); } });
            }
          });
          v.setOnLongClickListener(new View.OnLongClickListener() {
            @Override public boolean onLongClick(View w) {
              if (a.chosen == null) a.chosen = new java.util.LinkedHashMap<String, ImageView>();
              choose(a, id, v);
              return true;
            }
          });
        }
        count(a);
        a.more.setVisibility(a.shown.size() < a.total && all.length() > 0 ? View.VISIBLE : View.GONE);
      }
    });
  }

  private int side() { return (getResources().getDisplayMetrics().widthPixels - dp(40)) / 3; }

  private void count(Album a) {
    a.say.setText(a.total == 0 ? "Chưa có ảnh nào." : a.chosen != null ? "Bấm vào từng ảnh muốn xoá." : a.total + " ảnh. Bấm vào ảnh để hiện mã QR hoặc xoá. Bấm giữ để chọn nhiều ảnh.");
  }

  private void choose(Album a, String id, ImageView v) {
    boolean on = a.chosen.remove(id) == null;
    if (on) a.chosen.put(id, v);
    mark(v, on);
    paintChosen(a);
  }

  private void mark(ImageView v, boolean on) {
    GradientDrawable g = new GradientDrawable();
    g.setColor(0x66ff6a1a);
    g.setStroke(dp(4), ACC);
    v.setForeground(on ? g : null);
    v.setSelected(on);
  }

  /** Thanh Huỷ và Xoá nằm cố định phía trên các tab, để cuộn tới đâu cũng bấm được. */
  private void paintChosen(final Album a) {
    count(a);
    foot.removeAllViews();
    foot.setVisibility(a.chosen == null ? View.GONE : View.VISIBLE);
    if (a.chosen == null) return;
    final int n = a.chosen.size();
    Button no = button("Huỷ", false, new Runnable() {
      @Override public void run() {
        for (ImageView v : a.chosen.values()) mark(v, false);
        a.chosen = null;
        paintChosen(a);
      }
    });
    Button yes = button(n == 0 ? "Chưa chọn ảnh" : "Xoá " + n + " ảnh", true, new Runnable() {
      @Override public void run() {
        final Map<String, ImageView> all = new java.util.LinkedHashMap<String, ImageView>(a.chosen);
        toTrash(a.event, new ArrayList<String>(all.keySet()), new Runnable() {
          @Override public void run() {
            for (Map.Entry<String, ImageView> x : all.entrySet()) gone(a, x.getKey(), x.getValue());
            a.chosen = null;
            paintChosen(a);
          }
        });
      }
    });
    yes.setEnabled(n > 0);
    yes.setAlpha(n > 0 ? 1 : .5f);
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -2, 1);
    p.rightMargin = dp(8);
    foot.addView(no, p);
    foot.addView(yes, new LinearLayout.LayoutParams(0, -2, 2));
  }

  private void gone(Album a, String id, ImageView v) {
    if (!a.shown.remove(id)) return;
    a.grid.removeView(v);
    a.total--;
    count(a);
    if (a.shown.isEmpty() && a.total > 0) load(a);
  }

  /** Xoá như trên trang ảnh: ảnh vào Thùng rác, chưa mất hẳn. */
  private void toTrash(final JSONObject e, final List<String> ids, final Runnable then) {
    new AlertDialog.Builder(this).setTitle(ids.size() == 1 ? "Xoá ảnh này?" : "Xoá " + ids.size() + " ảnh?")
      .setMessage("Khách sẽ không xem được nữa. Ảnh nằm trong Thùng rác 30 ngày, trong thời gian đó tài khoản chính lấy lại được. Ảnh trong máy ảnh và điện thoại không bị xoá.")
      .setNegativeButton("Huỷ", null).setPositiveButton("Xoá", new DialogInterface.OnClickListener() {
        @Override public void onClick(DialogInterface d, int w) {
          call(new Ask() {
            @Override public JSONObject run() throws Exception {
              JSONObject j = ShootService.api(MainActivity.this).post("trash", new JSONObject().put("event", e.optString("id")).put("ids", new JSONArray(ids)));
              ShootService.forget(ids);
              return j;
            }
          }, new Answer() {
            @Override public void run(JSONObject j, String bad, int status) {
              if (bad != null) {
                toast(bad);
                return;
              }
              toast("Đã xoá " + ids.size() + " ảnh.");
              then.run();
              if (draw != null) draw.run();
            }
          });
        }
      }).show();
  }

  private void trashView(final JSONObject e) {
    open(PHOTOS);
    back = new Runnable() { @Override public void run() { go(PHOTOS); } };
    final String id = e.optString("id");
    add(page, text("Thùng rác", 24, INK, true), 8);
    add(page, text(e.optString("title"), 15, SOFT, false), 4);
    final TextView say = add(page, text("Đang tải…", 15, SOFT, false), 6);
    final GridLayout grid = new GridLayout(this);
    grid.setColumnCount(3);
    final List<String> ids = new ArrayList<String>();
    final Button all = add(page, button("Lấy lại tất cả", true, new Runnable() { @Override public void run() { restore(e, ids); } }), 12);
    all.setVisibility(View.GONE);
    add(page, button("Quay lại", false, new Runnable() { @Override public void run() { go(PHOTOS); } }), 10);
    add(page, grid, 12);
    call(new Ask() {
      @Override public JSONObject run() throws Exception { return ShootService.api(MainActivity.this).get("trash"); }
    }, new Answer() {
      @Override public void run(JSONObject j, String bad, int status) throws JSONException {
        if (bad != null) {
          say.setText(bad);
          return;
        }
        JSONArray items = j.getJSONArray("items");
        for (int i = 0; i < items.length(); i++) {
          final String x = items.getJSONObject(i).getString("id");
          if (!id.equals(items.getJSONObject(i).optString("event"))) continue;
          ids.add(x);
          // Nhiều quá thì chỉ hiện các ảnh vừa xoá gần đây.
          if (ids.size() > 90) continue;
          ImageView v = tile(grid, side(), "Ảnh đã xoá");
          picture(v, x, true);
          v.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View w) {
              new AlertDialog.Builder(MainActivity.this).setTitle("Lấy lại ảnh này?").setNegativeButton("Huỷ", null).setPositiveButton("Lấy lại", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface d, int b) { restore(e, java.util.Collections.singletonList(x)); }
              }).show();
            }
          });
        }
        say.setText(ids.isEmpty() ? "Không có ảnh nào đã xoá." : ids.size() + " ảnh đã xoá. Bấm vào ảnh để lấy lại." + (ids.size() > 90 ? " Màn này chỉ hiện 90 ảnh gần nhất." : ""));
        all.setVisibility(ids.size() > 1 ? View.VISIBLE : View.GONE);
      }
    });
  }

  private void restore(final JSONObject e, final List<String> ids) {
    call(new Ask() {
      @Override public JSONObject run() throws Exception { return ShootService.api(MainActivity.this).post("restore", new JSONObject().put("ids", new JSONArray(ids))); }
    }, new Answer() {
      @Override public void run(JSONObject j, String bad, int status) {
        toast(bad != null ? bad : "Đã lấy lại " + j.optInt("count") + " ảnh.");
        if (bad == null) trashView(e);
      }
    });
  }

  // ---------- Cài đặt ----------
  private void settingsView() {
    open(SETTINGS);
    add(page, text("Cài đặt", 26, INK, true), 8);
    add(page, text("Chụp và gửi ảnh", 15, SOFT, true), 20);
    add(page, button("Cỡ ảnh: " + sizeName(prefs().getInt("side", 0)), false, new Runnable() { @Override public void run() { sizes(); } }), 8);
    final int mode = ShootService.mode(this);
    add(page, button("Chỉnh ảnh sau khi chụp: " + MODES[mode], false, new Runnable() { @Override public void run() { modes(); } }), 10);
    if (mode == Desk.AUTO) add(page, button("Đặt mức chỉnh", false, new Runnable() { @Override public void run() { editView(null, null); } }), 10);
    add(page, button("Cách đặt máy ảnh", false, new Runnable() { @Override public void run() { help(); } }), 10);

    add(page, text("Cập nhật app", 15, SOFT, true), 24);
    add(page, text("Đang dùng bản " + Updater.version(this) + ".", 16, INK, false), 6);
    final TextView news = add(page, text("", 15, INK, false), 6);
    final TextView say = add(page, text("", 15, SOFT, false), 6);
    final Button get = add(page, button("", true, new Runnable() { @Override public void run() { update(); } }), 8);
    final Button ask = add(page, button("Kiểm tra bản mới", false, new Runnable() { @Override public void run() { Updater.check(MainActivity.this, false); } }), 8);
    add(page, button("Cài app cho điện thoại khác", false, new Runnable() {
      @Override public void run() { qr("RonBooth Máy ảnh", "Quét bằng điện thoại Android để tải app", prefs().getString("server", SERVER) + "/anh/app.apk", null, null); }
    }), 10);

    add(page, text("Khác", 15, SOFT, true), 24);
    add(page, button("Gửi nhật ký lỗi", false, new Runnable() {
      @Override public void run() { share("Nhật ký RonBooth Máy ảnh", "Bản " + Updater.version(MainActivity.this) + ", " + Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + "\n" + ShootService.log.text()); }
    }), 8);
    add(page, button("Đăng xuất", false, new Runnable() { @Override public void run() { signOut(); } }), 10);
    draw = new Runnable() {
      @Override public void run() {
        JSONObject f = Updater.fresh;
        news.setVisibility(f == null ? View.GONE : View.VISIBLE);
        if (f != null) news.setText("Có bản " + f.optString("version") + ": " + f.optString("notes"));
        say.setText(Updater.say);
        say.setVisibility(Updater.say.isEmpty() ? View.GONE : View.VISIBLE);
        get.setVisibility(f == null ? View.GONE : View.VISIBLE);
        if (f != null) get.setText("Cập nhật lên " + f.optString("version"));
        get.setEnabled(!Updater.busy);
        ask.setEnabled(!Updater.busy);
      }
    };
    draw.run();
  }

  private void signOut() {
    ShootService.stopShooting();
    final Api a = ShootService.api(this);
    event = null;
    prefs().edit().remove("token").remove("last").remove("limited").apply();
    new Thread() {
      @Override public void run() {
        try {
          a.post("logout", new JSONObject());
        } catch (Exception e) {
          // phiên tự hết hạn sau 30 ngày
        }
      }
    }.start();
    loginView("");
  }

  private void update() {
    // Cài bản mới làm app tắt hẳn, nên không làm khi đang chụp hoặc còn ảnh chưa lên.
    int wait = sending(null);
    if (ShootService.isShooting() || wait > 0) {
      new AlertDialog.Builder(this).setTitle("Chưa cập nhật được lúc này").setMessage(ShootService.isShooting() ? "App đang chụp, cập nhật sẽ làm app tắt. Hãy bấm Dừng chụp ở tab Chụp rồi cập nhật." : "Còn " + wait + " ảnh chưa lên web. Hãy đợi ảnh lên hết rồi cập nhật.").setPositiveButton("Đóng", null).show();
      return;
    }
    if (!getPackageManager().canRequestPackageInstalls()) {
      new AlertDialog.Builder(this).setTitle("Cho phép app tự cài bản mới").setMessage("Ở màn hình tiếp theo, bật cho phép RonBooth Máy ảnh, rồi quay lại bấm Cập nhật lần nữa. Chỉ cần làm một lần.").setNegativeButton("Để sau", null).setPositiveButton("Mở cài đặt", new DialogInterface.OnClickListener() {
        @Override public void onClick(DialogInterface d, int w) { startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName()))); }
      }).show();
      return;
    }
    Updater.install(this);
  }

  // ---------- Mã QR ----------
  /** `where`: đường dẫn ảnh, hoặc mã ảnh nếu ảnh nằm trong Thùng rác. */
  private void picture(final ImageView to, final String where, final boolean bin) {
    final int mine = turn;
    loader.execute(new Runnable() {
      @Override public void run() {
        if (mine != turn) return;
        try {
          Api a = ShootService.api(MainActivity.this);
          byte[] b = bin ? a.trashPicture(where) : a.picture(where);
          final Bitmap m = BitmapFactory.decodeByteArray(b, 0, b.length);
          runOnUiThread(new Runnable() {
            @Override public void run() {
              if (mine != turn) return;
              to.setImageBitmap(m);
              to.setTag(m);
            }
          });
        } catch (java.io.IOException x) {
          // Thiếu ảnh nhỏ thì vẫn bấm được để lấy mã QR.
        }
      }
    });
  }

  /** Máy chủ chưa đặt tên miền riêng cho khách thì trả về link không kèm tên miền: dùng địa chỉ trang ảnh. */
  private String link(JSONObject e) {
    String l = e.optString("link");
    return l.startsWith("/") ? prefs().getString("server", SERVER) + l : l;
  }

  private void eventQr(JSONObject e) { qr(e.optString("title"), "Quét mã để xem tất cả ảnh", link(e), null, null); }

  /** Mã QR của một ảnh, kèm nút xoá ảnh đó. `then` chạy sau khi đã xoá. */
  private void photo(final JSONObject e, final String id, Bitmap image, final Runnable then) {
    qr(e.optString("title"), "Quét mã để tải ảnh này", Qr.photoLink(link(e), id), image, new Runnable() {
      @Override public void run() {
        toTrash(e, java.util.Collections.singletonList(id), new Runnable() { @Override public void run() { if (then != null) then.run(); } });
      }
    });
  }

  /** Màn hình trắng, sáng hết cỡ để khách quét. */
  private void qr(final String title, String how, final String link, Bitmap image, final Runnable delete) {
    final Dialog d = new Dialog(this, android.R.style.Theme_Material_Light_NoActionBar);
    LinearLayout all = new LinearLayout(this);
    all.setOrientation(LinearLayout.VERTICAL);
    all.setGravity(Gravity.CENTER_HORIZONTAL);
    all.setPadding(dp(20), dp(24), dp(20), dp(24));
    all.setBackgroundColor(Color.WHITE);
    TextView t = add(all, text(title, 22, 0xff1b1918, true), 0);
    t.setGravity(Gravity.CENTER);
    int wide = getResources().getDisplayMetrics().widthPixels, high = getResources().getDisplayMetrics().heightPixels;
    if (image != null) {
      ImageView v = new ImageView(this);
      v.setImageBitmap(image);
      v.setAdjustViewBounds(true);
      LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, high / 5);
      p.topMargin = dp(12);
      all.addView(v, p);
    }
    int side = Math.min(wide - dp(40), high * 2 / 5);
    ImageView code = new ImageView(this);
    code.setImageBitmap(Qr.draw(link, side));
    code.setContentDescription("Mã QR: " + link);
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(side, side);
    p.topMargin = dp(8);
    all.addView(code, p);
    add(all, text(how, 18, 0xff1b1918, true), 4).setGravity(Gravity.CENTER);
    add(all, text(link, 13, 0xff5f5853, false), 4).setGravity(Gravity.CENTER);
    add(all, button("Gửi link", false, new Runnable() { @Override public void run() { share("Ảnh " + title, link); } }), 16);
    if (delete != null) add(all, button("Xoá ảnh", false, new Runnable() {
      @Override public void run() {
        d.dismiss();
        delete.run();
      }
    }), 10).setTextColor(BAD);
    add(all, button("Đóng", true, new Runnable() { @Override public void run() { d.dismiss(); } }), 10);
    ScrollView s = new ScrollView(this);
    s.setBackgroundColor(Color.WHITE);
    s.setFitsSystemWindows(true);
    s.addView(all);
    d.setContentView(s);
    android.view.WindowManager.LayoutParams w = d.getWindow().getAttributes();
    w.screenBrightness = 1;
    d.getWindow().setAttributes(w);
    d.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    d.show();
  }

  private void permit() {
    UsbManager m = (UsbManager) getSystemService(USB_SERVICE);
    UsbDevice d = UsbPipe.find(m);
    if (d == null) return;
    // Hệ thống điền kết quả vào intent nên phải là loại sửa được; chỉ gửi trong app này. Vòng đọc máy ảnh tự thấy khi có quyền.
    int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
    m.requestPermission(d, PendingIntent.getBroadcast(this, 0, new Intent("vn.ron.mayanh.USB").setPackage(getPackageName()), flags));
  }

  private void share(String subject, String body) {
    startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, subject).putExtra(Intent.EXTRA_TEXT, body), "Gửi qua"));
  }

  private void help() {
    new AlertDialog.Builder(this).setTitle("Cách đặt máy ảnh").setPositiveButton("Đóng", null).setMessage(
      "Sony A7 IV\n"
      + "1. MENU → Network → Cnct./Remote Sht. → Remote Shoot Function → Remote Shooting: On. Máy chưa lên phần mềm mới thì mục này tên là PC Remote.\n"
      + "2. Cũng trong Cnct./Remote Sht. → Remote Shoot Setting: Still Img. Save Dest. chọn Dest.+Camera, Save Image Size chọn Original.\n"
      + "3. Nếu chụp RAW+JPEG: RAW+J Save Image chọn JPEG Only cho nhanh.\n"
      + "4. Cắm cáp vào điện thoại, chọn Remote Shooting trên màn hình máy ảnh.\n\n"
      + "Panasonic Lumix (S5IIX, S1II)\n"
      + "1. Cắm cáp vào điện thoại, chọn PC(Tether) trên màn hình máy ảnh.\n"
      + "2. Để chất lượng ảnh là JPEG cho nhanh. RAW+JPEG cũng được, app chỉ gửi JPEG.\n\n"
      + "Leica SL3-S\n"
      + "1. MENU → USB Mode chọn PTP, không chọn Apple MFi. Tắt sạc qua USB nếu có mục này.\n"
      + "2. Lắp thẻ nhớ, đặt ảnh JPG hoặc DNG+JPG, rồi cắm cáp.\n\n"
      + "Canon 70D, M50\n"
      + "1. Tắt Wi-Fi trên máy ảnh, vì đang bật Wi-Fi thì cổng USB không chạy.\n"
      + "2. Lắp thẻ nhớ, đặt ảnh JPEG hoặc RAW+JPEG, tắt Auto power off.\n"
      + "3. Hai máy này không có cổng Type-C. 70D dùng cáp Type-C sang Mini USB, M50 dùng cáp Type-C sang Micro USB. Cáp phải truyền được dữ liệu, không phải cáp chỉ sạc.").show();
  }
}
