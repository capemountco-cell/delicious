// Pure Solana Pay helpers (no I/O), shared by the server and unit-tested with Node.

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SUB_DAYS = 30;
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

/** A Solana address: base58, 32 bytes (32–44 characters). */
export const isSolanaAddress = (s: unknown) => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

/** Solana Pay transfer request: wallets open it from a QR code or a tap. */
export function payURL(recipient: string, amount: number, reference: string): string {
  const q = new URLSearchParams({
    amount: amount.toFixed(2),
    "spl-token": USDC_MINT,
    reference,
    label: "Funimation",
    message: `Videos for ${SUB_DAYS} days`,
  });
  return `solana:${recipient}?${q}`;
}

export type Balance = { owner?: string; mint: string; accountIndex: number; uiTokenAmount: { amount: string } };
export type Tx = { meta: { err: unknown; preTokenBalances?: Balance[]; postTokenBalances?: Balance[] } | null };

/** How much USDC (in base units, 6 decimals) `owner` received in a transaction. */
export function received(tx: Tx, owner: string): bigint {
  if (!tx?.meta || tx.meta.err) return 0n;
  const sum = (list: Balance[] = []) =>
    list.filter((b) => b.owner === owner && b.mint === USDC_MINT).reduce((a, b) => a + BigInt(b.uiTokenAmount.amount), 0n);
  return sum(tx.meta.postTokenBalances) - sum(tx.meta.preTokenBalances);
}

export const baseUnits = (usdc: number) => BigInt(Math.round(usdc * 1_000_000));

