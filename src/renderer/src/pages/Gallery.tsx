import { accentVars } from "@shared/accent";
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type {
  BoothEvent,
  SessionRecord,
  Settings,
  ShareInfo,
} from "@shared/types";
import AlbumQr from "../components/AlbumQr";
import { useIdle } from "../lib/useIdle";
import { gifQr, sessionQr } from "../lib/qr";
import { ShareButtons } from "../components/ShareButtons";
import PinPad from "../components/PinPad";

/** Số lượt hiện mỗi lần; khách kéo xuống cuối thì bấm "Xem thêm". */
const PAGE = 24;

/**
 * Khách xem lại ảnh đã chụp của sự kiện đang chạy: chạm một ảnh để lấy lại mã QR tải ảnh
 * hoặc in lại (in lại vẫn tính vào giới hạn số tờ của sự kiện).
 */
export default function Gallery(): React.JSX.Element {
  const nav = useNavigate();
  const home = useCallback(() => nav("/"), [nav]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [ev, setEv] = useState<BoothEvent | null>(null);
  const [sessions, setSessions] = useState<SessionRecord[] | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<SessionRecord | null>(null);
  const [showAlbum, setShowAlbum] = useState(false);
  const [album, setAlbum] = useState<{ url: string | null; note: string | null }>({ url: null, note: null });

  useIdle(settings?.idleResetSec ?? 90, home);

  useEffect(() => {
    void (async () => {
      const [s, e] = await Promise.all([
        window.ronbooth.settings.get(),
        window.ronbooth.events.current(),
      ]);
      setSettings(s);
      setEv(e);
      setSessions(e ? await window.ronbooth.session.list(e.id) : []);
      if (e && e.albumQr !== false) setAlbum(await window.ronbooth.share.albumLink(e.id));
    })();
  }, []);

  // Tải ảnh thu nhỏ dần dần, chỉ cho những lượt đang hiện.
  useEffect(() => {
    if (!ev || !sessions) return;
    let alive = true;
    void (async () => {
      for (const s of sessions.slice(0, shown)) {
        if (!alive) return;
        if (thumbs[s.id]) continue;
        const src = await window.ronbooth.session.image(ev.id, s.id, 360);
        if (alive && src) setThumbs((t) => ({ ...t, [s.id]: src }));
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev, sessions, shown]);

  if (!settings || !sessions)
    return <div className="screen center">Đang tải…</div>;

  return (
    <div
      className="screen gallery"
      style={accentVars(ev?.accentColor) as React.CSSProperties}
    >
      <header className="gallery-head">
        <h2>Ảnh đã chụp</h2>
        <div className="row">
          {album.url && (
            <button className="primary" onClick={() => setShowAlbum(true)}>
              Album cả sự kiện
            </button>
          )}
          <button className="ghost" onClick={home}>
            Về màn chờ
          </button>
        </div>
      </header>
      {sessions.length === 0 ? (
        <p className="gallery-empty">
          Chưa có ảnh nào. Hãy chụp tấm đầu tiên nhé!
        </p>
      ) : (
        <div className="gallery-scroll">
          <div className="gallery-grid">
            {sessions.slice(0, shown).map((s) => (
              <button
                key={s.id}
                className="gallery-item"
                onClick={() => setOpen(s)}
              >
                {thumbs[s.id] ? (
                  <img src={thumbs[s.id]} alt="" />
                ) : (
                  <span className="ph" />
                )}
                <span className="time">{timeOf(s.createdAt)}</span>
              </button>
            ))}
          </div>
          {shown < sessions.length && (
            <button className="more" onClick={() => setShown((n) => n + PAGE)}>
              Xem thêm ({sessions.length - shown})
            </button>
          )}
        </div>
      )}
      {showAlbum && album.url && (
        <div className="gallery-detail" onClick={() => setShowAlbum(false)}>
          <div className="album-card" onClick={(e) => e.stopPropagation()}>
            <h2>Album ảnh cả sự kiện</h2>
            <AlbumQr url={album.url} size={320} />
            {album.note && <p className="hint">{album.note}</p>}
            <p className="hint">
              Điện thoại cần có internet (4G hoặc Wi‑Fi có mạng) để mở album.
            </p>
            <button className="ghost" onClick={() => setShowAlbum(false)}>
              Đóng
            </button>
          </div>
        </div>
      )}
      {open && ev && (
        <Detail
          rec={open}
          ev={ev}
          settings={settings}
          onClose={() => setOpen(null)}
          onDeleted={(id) => {
            setOpen(null);
            setSessions((l) => (l ? l.filter((x) => x.id !== id) : l));
          }}
        />
      )}
    </div>
  );
}

function Detail({
  rec,
  ev,
  settings,
  onClose,
  onDeleted,
}: {
  rec: SessionRecord;
  ev: BoothEvent;
  settings: Settings;
  onClose: () => void;
  onDeleted: (id: string) => void;
}): React.JSX.Element {
  const [askPin, setAskPin] = useState(false);
  // Xoá cần mã quản trị (nếu đã đặt) để khách không tự xoá ảnh. Ảnh vào Thùng rác, lấy lại được.
  const doDelete = async (): Promise<void> => {
    if (
      !window.confirm(
        "Xoá lượt chụp này? Ảnh sẽ vào Thùng rác của máy, vẫn lấy lại được.",
      )
    )
      return;
    await window.ronbooth.session.remove(ev.id, [rec.id]);
    onDeleted(rec.id);
  };
  const askDelete = async (): Promise<void> => {
    if (await window.ronbooth.settings.checkPin("")) return doDelete();
    setAskPin(true);
  };
  const [img, setImg] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [share, setShare] = useState<ShareInfo | null>(null);
  const [copies, setCopies] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [qrNote, setQrNote] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const [gif, setGif] = useState<string | null>(null);
  const [gifCode, setGifCode] = useState<string | null>(null);

  useEffect(() => {
    void window.ronbooth.session.gif(ev.id, rec.id).then(async (g) => {
      setGif(g);
      if (g && settings.share.qrSource === "drive")
        setGifCode(await gifQr(rec.id, 400));
    });
  }, [ev.id, rec.id, settings.share.qrSource]);

  useEffect(() => {
    void (async () => {
      setImg(await window.ronbooth.session.image(ev.id, rec.id, 1200));
      setShare(await window.ronbooth.share.info());
      const r = await sessionQr(rec.id, 400, setQrNote);
      setQr(r.qr);
      setOnline(r.online);
    })();
  }, [ev.id, rec.id]);

  const reprint = async (): Promise<void> => {
    setBusy(true);
    setMsg("Đang in ảnh…");
    try {
      const r = await window.ronbooth.printer.print({
        sessionId: rec.id,
        eventId: ev.id,
        copies,
      });
      setMsg(
        r.ok
          ? (r.note ?? "Ảnh đang được in, vui lòng chờ ở khay máy in")
          : `Không in được: ${r.error}`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {askPin && (
        <PinPad
          onCancel={() => setAskPin(false)}
          onSubmit={async (pin) => {
            if (!(await window.ronbooth.settings.checkPin(pin)))
              return "Sai mã";
            setAskPin(false);
            await doDelete();
            return null;
          }}
        />
      )}
      <div className="gallery-detail" onClick={onClose}>
        <div className="gallery-card" onClick={(e) => e.stopPropagation()}>
          <div className={gif ? "pics" : undefined}>
            {img ? (
              <img className="preview" src={img} alt="" />
            ) : (
              <div className="preview ph" />
            )}
            {gif && (
              <div className="gif-side">
                <img src={gif} alt="Ảnh GIF" />
                {gifCode && (
                  <>
                    <img className="qr" src={gifCode} alt="QR ảnh GIF" />
                    <p>Quét mã này để tải ảnh GIF</p>
                  </>
                )}
              </div>
            )}
          </div>
          <div className="actions">
            <h2>Ảnh lúc {timeOf(rec.createdAt)}</h2>
            {qrNote && <p className="hint">{qrNote}</p>}
            {qr ? (
              <>
                <img className="qr" src={qr} alt="QR" />
                <p>Quét mã để tải ảnh về điện thoại</p>
                {!online && share?.wifiName && (
                  <p className="wifi">
                    Kết nối Wi‑Fi <b>{share.wifiName}</b>
                    {share.wifiPassword ? (
                      <>
                        {" "}
                        mật khẩu <b>{share.wifiPassword}</b>
                      </>
                    ) : null}{" "}
                    trước khi quét
                  </p>
                )}
              </>
            ) : null}
            {settings.printer.enabled &&
              !rec.compositeFile.endsWith(".gif") && (
                <>
                  <div className="copies">
                    <span>Số bản in</span>
                    <button
                      onClick={() => setCopies((c) => Math.max(1, c - 1))}
                    >
                      −
                    </button>
                    <b>{copies}</b>
                    <button
                      onClick={() => setCopies((c) => Math.min(10, c + 1))}
                    >
                      +
                    </button>
                  </div>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => void reprint()}
                  >
                    In lại ảnh này
                  </button>
                </>
              )}
            <ShareButtons
              rec={rec}
              ev={ev}
              qr={qr}
              share={share}
              online={online}
            />
            {msg && <p>{msg}</p>}
            <button className="ghost" onClick={onClose}>
              Đóng
            </button>
            <button className="danger del-btn" onClick={() => void askDelete()}>
              Xoá ảnh này
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function timeOf(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
