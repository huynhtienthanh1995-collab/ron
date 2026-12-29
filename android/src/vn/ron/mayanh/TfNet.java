package vn.ron.mayanh;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.HashMap;
import java.util.Map;
import org.tensorflow.lite.Interpreter;

/** Chạy hai mô hình khuôn mặt ngay trên điện thoại, ảnh không gửi đi đâu. */
final class TfNet implements FaceFinder.Net {
  private static FaceFinder finder;
  private static boolean broken;

  /** null khi điện thoại này không chạy được mô hình: vẫn chỉnh sáng, màu và mịn da được. */
  static synchronized FaceFinder finder(Context c) {
    if (finder == null && !broken) {
      try {
        finder = new FaceFinder(new TfNet(c));
      } catch (IOException | RuntimeException | LinkageError e) {
        ShootService.log.add("nhận mặt: " + e);
        broken = true;
      }
    }
    return finder;
  }

  private final Interpreter detector, mesh;

  private TfNet(Context c) throws IOException {
    Interpreter.Options o = new Interpreter.Options().setNumThreads(2);
    detector = new Interpreter(load(c, "face_detector.tflite"), o);
    mesh = new Interpreter(load(c, "face_landmarks_detector.tflite"), o);
  }

  private static ByteBuffer load(Context c, String name) throws IOException {
    InputStream in = c.getAssets().open(name);
    try {
      ByteArrayOutputStream all = new ByteArrayOutputStream();
      byte[] b = new byte[65536];
      for (int n; (n = in.read(b)) > 0; ) all.write(b, 0, n);
      ByteBuffer d = ByteBuffer.allocateDirect(all.size()).order(ByteOrder.nativeOrder());
      d.put(all.toByteArray());
      d.rewind();
      return d;
    } finally {
      in.close();
    }
  }

  private static ByteBuffer room(int floats) { return ByteBuffer.allocateDirect(floats * 4).order(ByteOrder.nativeOrder()); }

  private static void run(Interpreter i, float[] in, float[] a, float[] b) {
    ByteBuffer x = room(in.length), p = room(a.length), q = room(b.length);
    x.asFloatBuffer().put(in);
    Map<Integer, Object> out = new HashMap<Integer, Object>();
    out.put(0, p);
    out.put(1, q);
    i.runForMultipleInputsOutputs(new Object[] {x}, out);
    p.rewind();
    q.rewind();
    p.asFloatBuffer().get(a);
    q.asFloatBuffer().get(b);
  }

  @Override public synchronized void detect(float[] in, float[] boxes, float[] scores) { run(detector, in, boxes, scores); }

  @Override public synchronized float mesh(float[] in, float[] points) {
    float[] sure = new float[1];
    run(mesh, in, points, sure);
    return sure[0];
  }
}
