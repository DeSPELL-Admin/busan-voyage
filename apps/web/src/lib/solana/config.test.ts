import { test } from "node:test";
import assert from "node:assert/strict";
import { explorerTxUrl, readSolanaConfig } from "./config.ts";

test("솔라나 설정: devnet 기본, 로컬 허용", () => {
  assert.deepEqual(readSolanaConfig({}), { cluster: "devnet", rpcUrl: "https://api.devnet.solana.com" });
  assert.deepEqual(readSolanaConfig({ cluster: " LocalNet ", rpcUrl: "http://127.0.0.1:8989" }), {
    cluster: "localnet",
    rpcUrl: "http://127.0.0.1:8989",
  });
});

test("솔라나 설정: 다른 망과 메인넷 RPC는 거절", () => {
  assert.throws(() => readSolanaConfig({ cluster: "testnet" }), /devnet 또는 localnet/);
  assert.throws(() => readSolanaConfig({ cluster: "mainnet-beta" }), /devnet 또는 localnet/);
  assert.throws(() => readSolanaConfig({ rpcUrl: "https://api.mainnet-beta.solana.com" }), /메인넷/);
});

test("탐색기 링크: 로컬은 custom RPC로 연다", () => {
  assert.equal(explorerTxUrl("sig", { cluster: "devnet", rpcUrl: "x" }), "https://explorer.solana.com/tx/sig?cluster=devnet");
  assert.equal(
    explorerTxUrl("sig", { cluster: "localnet", rpcUrl: "http://127.0.0.1:8989" }),
    "https://explorer.solana.com/tx/sig?cluster=custom&customUrl=http%3A%2F%2F127.0.0.1%3A8989",
  );
});
