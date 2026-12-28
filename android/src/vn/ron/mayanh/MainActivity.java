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

/** Bốn màn hình: đăng nhập, chọn sự kiện, chụp, ảnh trong album. */
public class MainActivity extends Activity {
  static final String SERVER = "https://photo.ronentertainment.com";
  private static final int BG = 0xff131211, CARD = 0xff1e1c1b, LINE = 0xff4a4541, INK = 0xfff6f3f0, SOFT = 0xffb3aca6, ACC = 0xffff6a1a, BAD = 0xffff9d8f, GOOD = 0xff5ccf8a;

  private LinearLayout page;
  private ScrollView scroll;
  private JSONObject event;
  /** Tăng khi đổi màn hình, để kết quả tải chậm của màn trước không chen vào. */
  private int turn;
  private Runnable draw;
  private boolean asked;
  private boolean album;
  private static final int ASK_NOTE = 1, ASK_PHOTOS = 2, PICK = 3;
  private final ExecutorService loader = Executors.newFixedThreadPool(3);

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().setStatusBarColor(BG);
    getWindow().setNavigationBarColor(BG);
    scroll = new ScrollView(this);
    scroll.setBackgroundColor(BG);
    scroll.setFillViewport(true);
    scroll.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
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
    setContentView(scroll);
    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != 0) requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTE);
    if (prefs().getString("token", null) == null) loginView("");
    else if (ShootService.isShooting()) shootAgain();
    else eventsView();
  }

  @Override protected void onStart() {
    super.onStart();
    ShootService.screen = new Runnable() { @Override public void run() { if (draw != null) draw.run(); } };
    ShootService.screen.run();
    if (!ShootService.isShooting() && prefs().getString("token", null) != null && !ShootService.store(this).all().isEmpty()) ShootService.start(this, null, null);
  }

  @Override protected void onStop() {
    ShootService.screen = null;
    super.onStop();
  }

  @Override protected void onDestroy() {
    loader.shutdownNow();
    super.onDestroy();
  }

  @Override protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    asked = false;
  }

  @Override public void onBackPressed() {
    if (event == null) super.onBackPressed();
    else if (album) shootView(event);
    else eventsView();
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
    event = null;
    album = false;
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
    clear();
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
    clear();
    add(page, text("Chọn sự kiện để chụp", 26, INK, true), 8);
    add(page, button("Tạo sự kiện mới", true, new Runnable() { @Override public void run() { create(); } }), 16);
    final LinearLayout list = new LinearLayout(this);
    list.setOrientation(LinearLayout.VERTICAL);
    final TextView say = text("Đang tải…", 15, SOFT, false);
    add(page, say, 16);
    add(page, list, 0);
    final TextView left = text("", 15, SOFT, false);
    add(page, left, 12);
    final Button again = button("Tải lại danh sách", false, new Runnable() { @Override public void run() { eventsView(); } });
    add(page, again, 20);
    add(page, button("Đăng xuất", false, new Runnable() {
      @Override public void run() {
        ShootService.stopShooting();
        final Api a = ShootService.api(MainActivity.this);
        prefs().edit().remove("token").apply();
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
    }), 10);
    draw = new Runnable() {
      @Override public void run() {
        int n = ShootService.store(MainActivity.this).all().size();
        left.setText(n > 0 ? n + " ảnh đang chờ lên web." : "");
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
        prefs().edit().putBoolean("owner", j.optBoolean("owner")).apply();
        JSONArray all = j.getJSONArray("events");
        int n = 0;
        for (int i = 0; i < all.length(); i++) if (all.getJSONObject(i).optBoolean("up")) {
          row(list, all.getJSONObject(i));
          n++;
        }
        say.setText(n > 0 ? "" : "Chưa có sự kiện nào. Bấm Tạo sự kiện mới.");
        say.setVisibility(n > 0 ? View.GONE : View.VISIBLE);
      }
    });
  }

  private void row(LinearLayout list, final JSONObject e) {
    String name = e.optString("title", "Sự kiện chưa đặt tên");
    Button b = button(name + "\n" + e.optInt("count") + " ảnh", false, new Runnable() { @Override public void run() { shootView(e); } });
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
              shootView(j);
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
      shootView(new JSONObject(prefs().getString("last", "{}")));
    } catch (JSONException e) {
      eventsView();
    }
  }

  private void shootView(final JSONObject e) {
    final String id = e.optString("id"), title = e.optString("title");
    if (ShootService.isShooting() && !id.equals(ShootService.event)) {
      new AlertDialog.Builder(this).setTitle("Đang chụp vào sự kiện khác").setMessage(ShootService.title + "\n\nBấm Dừng chụp ở sự kiện đó trước khi chuyển.").setPositiveButton("Mở sự kiện đó", new DialogInterface.OnClickListener() {
        @Override public void onClick(DialogInterface d, int w) { shootAgain(); }
      }).setNegativeButton("Huỷ", null).show();
      return;
    }
    clear();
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
    final Button retry = add(page, button("Thử lại ảnh lỗi", false, new Runnable() { @Override public void run() { ShootService.retry(); } }), 10);
    final Button relog = add(page, button("Đăng nhập lại", true, new Runnable() { @Override public void run() { loginView(""); } }), 10);
    final Button face = button("Tìm theo khuôn mặt", false, new Runnable() { @Override public void run() { faces(e); } });
    final Button size = button("", false, new Runnable() { @Override public void run() { sizes(); } });
    final Button phone = button("Chụp bằng điện thoại", false, new Runnable() { @Override public void run() { phoneShoot(); } });
    final Button phoneOff = button("Ngừng lấy ảnh điện thoại", false, new Runnable() { @Override public void run() { ShootService.stopPhone(); } });
    pair(phone, button("Chọn ảnh có sẵn", false, new Runnable() { @Override public void run() { choose(); } }));
    add(page, phoneOff, 10);
    final boolean linked = link(e).contains("/e/");
    if (linked) pair(button("Mã QR sự kiện", false, new Runnable() {
      @Override public void run() { qr(title, "Quét mã để xem tất cả ảnh", link(e), null); }
    }), button("Ảnh và mã QR từng ảnh", false, new Runnable() { @Override public void run() { albumView(e); } }));
    pair(size, face);
    final GridLayout grid = new GridLayout(this);
    grid.setColumnCount(3);
    add(page, grid, 12);
    final Button stop = button("Dừng chụp", false, new Runnable() { @Override public void run() { ShootService.stopShooting(); } });
    pair(button("Cách đặt máy ảnh", false, new Runnable() { @Override public void run() { help(); } }), stop);
    pair(button("Sự kiện khác", false, new Runnable() { @Override public void run() { eventsView(); } }), button("Gửi nhật ký lỗi", false, new Runnable() {
      @Override public void run() { share("Nhật ký RonBooth Máy ảnh", Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + "\n" + ShootService.log.text()); }
    }));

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
                say.setText("Ảnh mới chụp trong app Camera tự lên album này, kể cả ảnh không liên quan. Chụp xong hãy bấm Ngừng lấy ảnh điện thoại.");
                line = GOOD;
                break;
              }
              head.setText("Đang chờ máy ảnh");
              say.setText("Cắm cáp Type-C từ máy ảnh vào điện thoại. Lần đầu thì xem Cách đặt máy ảnh ở dưới. Ảnh chụp lúc chưa nối chỉ nằm trên thẻ nhớ.");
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
          int wait = 0;
          for (Store.Shot x : ShootService.store(MainActivity.this).all()) if (x.event.equals(id)) wait++;
          int sent = same ? ShootService.sent : 0;
          num[0].setText(String.valueOf(Math.max(same ? ShootService.got : 0, Math.max(sent, wait))));
          num[1].setText(String.valueOf(sent));
          num[2].setText(String.valueOf(wait));
          long speed = wait > 0 ? ShootService.speed() : 0;
          pace.setVisibility(wait > 0 ? View.VISIBLE : View.GONE);
          pace.setText(speed > 0 ? "Mạng đang gửi khoảng " + String.format(java.util.Locale.ROOT, "%.1f", speed / 1e6).replace('.', ',') + " MB mỗi giây." : "Đang gửi ảnh…");
          size.setText("Cỡ ảnh: " + sizeName(prefs().getInt("side", 0)));
          Map<String, String> bad = ShootService.bad();
          List<String> say = new ArrayList<String>();
          if (s == ShootService.State.READY && !ShootService.message.isEmpty()) say.add(ShootService.message);
          if (same && s != ShootService.State.WAITING && ShootService.phone) say.add("Đang lấy cả ảnh chụp bằng điện thoại.");
          if (ShootService.picking > 0) say.add("Đang chép " + ShootService.picking + " ảnh từ điện thoại…");
          if (ShootService.pickFailed > 0) say.add(ShootService.pickFailed + " ảnh trong điện thoại không lấy được: " + ShootService.pickError);
          if (same && ShootService.trashed > 0) say.add(ShootService.trashed + " ảnh đã bị xoá khỏi album trước đó nên không lên lại. Lấy lại ở Thùng rác trên trang ảnh.");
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
              @Override public void onClick(View w) { photoQr(e, x.id, x.image); }
            });
          }
        }
      }
    };
    draw.run();
    if (!ShootService.isShooting()) ShootService.start(this, id, title);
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
        if (draw != null) draw.run();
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
        @Override public void onClick(DialogInterface d, int w) { qr(e.optString("title"), "Quét mã, gửi selfie để tìm ảnh của bạn", link(e) + "#mat", null); }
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

  // ---------- Album và mã QR ----------
  private void albumView(final JSONObject e) {
    clear();
    event = e;
    album = true;
    add(page, text(e.optString("title"), 24, INK, true), 8);
    final TextView say = add(page, text("Đang tải…", 15, SOFT, false), 6);
    final GridLayout grid = new GridLayout(this);
    grid.setColumnCount(3);
    add(page, grid, 12);
    final Button more = button("Xem thêm ảnh", false, new Runnable() { @Override public void run() { load(e, grid, say); } });
    more.setTag("more");
    more.setVisibility(View.GONE);
    add(page, more, 12);
    add(page, button("Quay lại", false, new Runnable() { @Override public void run() { shootView(e); } }), 10);
    load(e, grid, say);
  }

  private void load(final JSONObject e, final GridLayout grid, final TextView say) {
    final int from = grid.getChildCount();
    final View more = page.findViewWithTag("more");
    more.setEnabled(false);
    call(new Ask() {
      @Override public JSONObject run() throws Exception { return ShootService.api(MainActivity.this).post("shots", new JSONObject().put("event", e.optString("id")).put("skip", from)); }
    }, new Answer() {
      @Override public void run(JSONObject j, String bad, int status) throws JSONException {
        more.setEnabled(true);
        if (bad != null) {
          say.setText(bad);
          more.setVisibility(View.VISIBLE);
          return;
        }
        JSONArray all = j.getJSONArray("items");
        int total = j.getInt("total"), side = (getResources().getDisplayMetrics().widthPixels - dp(40)) / 3;
        for (int i = 0; i < all.length(); i++) {
          final String id = all.getJSONObject(i).getString("id");
          final ImageView v = tile(grid, side, all.getJSONObject(i).optString("name", "Ảnh"));
          picture(v, "/a/" + id + "/" + all.getJSONObject(i).getString("pic"));
          v.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View w) { photoQr(e, id, (Bitmap) v.getTag()); }
          });
        }
        say.setText(total == 0 ? "Chưa có ảnh nào." : total + " ảnh. Bấm vào ảnh để hiện mã QR của ảnh đó.");
        more.setVisibility(grid.getChildCount() < total && all.length() > 0 ? View.VISIBLE : View.GONE);
      }
    });
  }

  private void picture(final ImageView to, final String path) {
    final int mine = turn;
    loader.execute(new Runnable() {
      @Override public void run() {
        if (mine != turn) return;
        try {
          byte[] b = ShootService.api(MainActivity.this).picture(path);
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

  private void photoQr(JSONObject e, String id, Bitmap image) { qr(e.optString("title"), "Quét mã để tải ảnh này", Qr.photoLink(link(e), id), image); }

  /** Màn hình trắng, sáng hết cỡ để khách quét. */
  private void qr(final String title, String how, final String link, Bitmap image) {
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
