import { test } from "node:test";
import assert from "node:assert/strict";
import { base58, baseUnits, isSolanaAddress, payURL, received, USDC_MINT } from "./solana.ts";

const WALLET = "3DXNRnYZZoBymXXjtRhCsC9mb6usqykh3kgLjbWkzYWn";

test("base58 matches known encodings", () => {
  assert.equal(base58(new Uint8Array([0, 0, 1])), "112");
  assert.equal(base58(new TextEncoder().encode("hello world")), "StV1DL6CwTryKyV");
  assert.ok(isSolanaAddress(base58(new Uint8Array(32).fill(255))));
});

test("Solana addresses are recognised", () => {
  assert.ok(isSolanaAddress(WALLET));
  assert.ok(!isSolanaAddress("0x1234"));
  assert.ok(!isSolanaAddress("3DXNRnYZZoBymXXjtRhCsC9mb6usqykh3kgLjbWkzYW0")); // 0 isn't base58
});

test("the pay link is a Solana Pay USDC transfer request", () => {
  const u = new URL(payURL(WALLET, 0.99, "REF"));
  assert.equal(u.protocol, "solana:");
  assert.equal(u.pathname, WALLET);
  assert.equal(u.searchParams.get("amount"), "0.99");
  assert.equal(u.searchParams.get("spl-token"), USDC_MINT);
  assert.equal(u.searchParams.get("reference"), "REF");
});

test("received counts only USDC that reached the wallet, in a successful transaction", () => {
  const bal = (owner: string, amount: string, mint = USDC_MINT) => ({ owner, mint, accountIndex: 1, uiTokenAmount: { amount } });
  const tx = { meta: { err: null, preTokenBalances: [bal(WALLET, "5000000"), bal("payer", "2000000")], postTokenBalances: [bal(WALLET, "5990000"), bal("payer", "1010000")] } };
  assert.equal(received(tx, WALLET), 990000n);
  assert.ok(received(tx, WALLET) >= baseUnits(0.99));
  // A new token account (no balance before) still counts.
  assert.equal(received({ meta: { err: null, postTokenBalances: [bal(WALLET, "990000")] } }, WALLET), 990000n);
  // Failed transactions and other tokens don't.
  assert.equal(received({ meta: { ...tx.meta, err: { InstructionError: [] } } }, WALLET), 0n);
  assert.equal(received({ meta: { err: null, postTokenBalances: [bal(WALLET, "990000", "OtherMint")] } }, WALLET), 0n);
  assert.ok(received({ meta: { err: null, postTokenBalances: [bal(WALLET, "980000")] } }, WALLET) < baseUnits(0.99));
});
