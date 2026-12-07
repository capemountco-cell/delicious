// Crypto subscriptions, paid straight to the owner's Solana wallet in USDC (Solana Pay).
// A payment request carries a random `reference` key; the wallet adds it to the transfer, so the
// server finds the transaction by that key on-chain and checks that the wallet received the amount.
// Paying unlocks videos on that device for 30 days. No processor, no keys: only public RPC reads.
import { rest } from "./db.ts";

import { base58, baseUnits, isSolanaAddress, payURL, received, SUB_DAYS, type Tx } from "./solana.ts";

export { isSolanaAddress };
/** An unpaid request stops being checked after this long (a new one is made on the next tap). */
const REQUEST_MINUTES = 30;
const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";

// deno-lint-ignore no-explicit-any
async function rpc(url: string, method: string, params: unknown[]): Promise<any> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`solana ${method}: ${j.error.message ?? JSON.stringify(j.error)}`);
  return j.result;
}

// deno-lint-ignore no-explicit-any
export type Cfg = Record<string, any>;
export const priceOf = (cfg: Cfg) => {
  const p = Number(cfg.sub_price_usdc ?? 0.99);
  return Number.isFinite(p) && p > 0 ? p : 0.99;
};
export const paywallOn = (cfg: Cfg) => cfg.paywall_enabled === true && isSolanaAddress(cfg.wallet_address);

export type Access = { paywall: boolean; subscribed: boolean; expires_at: string | null; price: number; currency: "USDC" };

export async function access(device: string, cfg: Cfg): Promise<Access> {
  const [sub]: { expires_at: string }[] = device
    ? await rest(`delicious_subscriptions?device_id=eq.${encodeURIComponent(device)}&select=expires_at`)
    : [];
  const live = !!sub && Date.parse(sub.expires_at) > Date.now();
  return { paywall: paywallOn(cfg), subscribed: live, expires_at: live ? sub.expires_at : null, price: priceOf(cfg), currency: "USDC" };
}

type Payment = { id: string; device_id: string; reference: string; recipient: string; amount: string; status: string; created_at: string };

function publicPayment(p: Payment) {
  const amount = Number(p.amount);
  return {
    id: p.id,
    status: p.status,
    amount,
    currency: "USDC",
    network: "Solana",
    recipient: p.recipient,
    reference: p.reference,
    url: payURL(p.recipient, amount, p.reference),
    expires_at: new Date(Date.parse(p.created_at) + REQUEST_MINUTES * 60_000).toISOString(),
  };
}

/** A payment request for this device (reuses an open one, so taps don't pile up requests). */
export async function createPayment(device: string, cfg: Cfg) {
  if (!paywallOn(cfg)) return { error: "Payments are off" };
  const since = new Date(Date.now() - (REQUEST_MINUTES - 5) * 60_000).toISOString();
  const [open]: Payment[] = await rest(
    `delicious_payments?device_id=eq.${encodeURIComponent(device)}&status=eq.pending&recipient=eq.${cfg.wallet_address}&created_at=gte.${since}&order=created_at.desc&limit=1&select=*`,
  );
  if (open) return publicPayment(open);
  const reference = base58(crypto.getRandomValues(new Uint8Array(32)));
  const [row]: Payment[] = await rest("delicious_payments", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ device_id: device, reference, recipient: cfg.wallet_address, amount: priceOf(cfg) }),
  });
  return publicPayment(row);
}

/** Looks for the payment on-chain; once found, the device's subscription runs 30 more days. */
export async function checkPayment(id: string, device: string, cfg: Cfg) {
  const [p]: Payment[] = await rest(`delicious_payments?id=eq.${id}&device_id=eq.${encodeURIComponent(device)}&select=*`);
  if (!p) return null;
  if (p.status === "pending") {
    const url = typeof cfg.solana_rpc === "string" && cfg.solana_rpc.startsWith("https://") ? cfg.solana_rpc : DEFAULT_RPC;
    const sigs: { signature: string; err: unknown }[] = await rpc(url, "getSignaturesForAddress", [p.reference, { limit: 10, commitment: "confirmed" }]);
    for (const s of sigs.filter((s) => !s.err)) {
      const tx: Tx = await rpc(url, "getTransaction", [s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
      if (received(tx, p.recipient) < baseUnits(Number(p.amount))) continue;
      // The signature is unique in the table, so one transfer can never pay twice.
      const paid = await rest(`delicious_payments?id=eq.${p.id}&status=eq.pending`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ status: "paid", signature: s.signature, paid_at: new Date().toISOString() }),
      }).catch(() => []);
      if (paid.length) await extend(p.device_id);
      p.status = "paid";
      break;
    }
    if (p.status === "pending" && Date.now() - Date.parse(p.created_at) > REQUEST_MINUTES * 60_000) {
      await rest(`delicious_payments?id=eq.${p.id}&status=eq.pending`, { method: "PATCH", body: JSON.stringify({ status: "expired" }) });
      p.status = "expired";
    }
  }
  return { ...publicPayment(p), access: await access(device, cfg) };
}

async function extend(device: string): Promise<void> {
  const [sub]: { expires_at: string }[] = await rest(`delicious_subscriptions?device_id=eq.${encodeURIComponent(device)}&select=expires_at`);
  const from = Math.max(Date.now(), sub ? Date.parse(sub.expires_at) : 0);
  await rest("delicious_subscriptions?on_conflict=device_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ device_id: device, expires_at: new Date(from + SUB_DAYS * 86_400_000).toISOString(), updated_at: new Date().toISOString() }),
  });
}
