import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { checkPayment, startPayment, type Payment } from "../lib/api.ts";
import { setAccess, useAccess } from "../lib/access.ts";
import { Close, PlayCircle } from "../icons.tsx";

/**
 * Unlock videos for 30 days with USDC on Solana, paid straight to the owner's wallet (Solana Pay).
 * Shows a QR code for a phone wallet and an "Open wallet" link on this device, then watches the
 * blockchain until the payment lands.
 */
export function Paywall({ onClose }: { onClose: () => void }) {
  const access = useAccess();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const timer = useRef<number>();

  useEffect(() => {
    let alive = true;
    startPayment()
      .then(async (p) => {
        if (!alive) return;
        setPayment(p);
        setQr(await QRCode.toDataURL(p.url, { margin: 1, width: 440, color: { dark: "#000000", light: "#ffffff" } }));
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, []);

  // Check the blockchain every few seconds until the payment shows up.
  useEffect(() => {
    if (!payment || done) return;
    const tick = async () => {
      try {
        const p = await checkPayment(payment.id);
        if (p.status === "paid") {
          setDone(true);
          setAccess(p.access);
          return;
        }
        if (p.status === "expired") {
          setPayment(null);
          setError("That payment request ran out. Close this and tap play to start again.");
          return;
        }
      } catch {
        /* keep trying */
      }
      timer.current = window.setTimeout(tick, 3000);
    };
    timer.current = window.setTimeout(tick, 3000);
    return () => clearTimeout(timer.current);
  }, [payment, done]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  const until = access.expires_at ? new Date(access.expires_at).toLocaleDateString(undefined, { month: "long", day: "numeric" }) : null;
  const price = (payment?.amount ?? access.price).toFixed(2);

  return (
    <div className="settings-backdrop" onClick={(e) => { e.stopPropagation(); onClose(); }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="settings-sheet paywall" role="dialog" aria-modal="true" aria-labelledby="paywall-title" onClick={(e) => e.stopPropagation()}>
        <div className="settings-head">
          <h2 id="paywall-title">{done ? "Videos unlocked" : "Unlock videos"}</h2>
          <button className="settings-close" aria-label="Close" onClick={onClose}><Close /></button>
        </div>

        {done ? (
          <div className="paywall-done">
            <PlayCircle />
            <p>Payment received. Every post plays as a video{until ? ` until ${until}` : " for 30 days"}.</p>
            <button className="pill" onClick={onClose}>Start watching</button>
          </div>
        ) : (
          <>
            <p className="paywall-price"><b>${price}</b> for 30 days</p>
            <p className="paywall-note">Paid in USDC on Solana, straight from your wallet. No account needed: videos unlock on this device.</p>
            <div className="paywall-qr">
              {qr ? <img src={qr} alt="Payment QR code" width={220} height={220} /> : error ? null : <div className="loader" aria-label="Loading" />}
            </div>
            {error && <p className="paywall-error" role="alert">{error}</p>}
            {payment && (
              <>
                <a className="pill" href={payment.url}>Open wallet</a>
                <p className="paywall-status" role="status"><span className="loader" aria-hidden="true" /> Waiting for payment…</p>
                <p className="paywall-fine">Scan with Phantom, Solflare or another Solana wallet, or tap Open wallet on this phone. Pay with the QR code or button so the payment is recognised; a plain transfer to the address isn't.</p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
