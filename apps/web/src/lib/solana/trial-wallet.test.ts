import { test } from "node:test";
import assert from "node:assert/strict";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { TRIAL_WALLET_NAME, TrialWalletAdapter, trialWallets } from "./trial-wallet.ts";

test("체험 지갑: 데모 모드에서만 목록에 들어간다", () => {
  assert.equal(trialWallets("chain").length, 0);
  const list = trialWallets("demo");
  assert.equal(list.length, 1);
  assert.equal(list[0]!.name, TRIAL_WALLET_NAME);
  assert.equal(list[0]!.readyState, WalletReadyState.Loadable);
});

test("체험 지갑: 연결하면 새 주소, 끊으면 비고, 다시 연결하면 다른 주소", async () => {
  const w = new TrialWalletAdapter("demo");
  const events: string[] = [];
  w.on("connect", () => events.push("connect"));
  w.on("disconnect", () => events.push("disconnect"));
  // assert.equal(…, null)이 publicKey 타입을 좁히지 않게 함수로 읽는다
  const addr = () => w.publicKey?.toBase58() ?? null;
  assert.equal(addr(), null);
  await w.connect();
  const first = addr();
  assert.match(first ?? "", /^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
  assert.equal(w.connected, true);
  await w.connect(); // 이미 연결돼 있으면 같은 주소로 connect만 다시 알린다
  assert.equal(addr(), first);
  await w.disconnect();
  assert.equal(addr(), null);
  await w.connect();
  assert.notEqual(addr(), first);
  assert.deepEqual(events, ["connect", "connect", "disconnect", "connect"]);
});

test("체험 지갑: 서명 기능이 없고 거래는 보내지 않는다", async () => {
  const w = new TrialWalletAdapter("demo");
  await w.connect();
  assert.equal("signTransaction" in w, false);
  assert.equal("signMessage" in w, false);
  await assert.rejects(() => w.sendTransaction(), /거래를 보내지 않아요/);
});

test("체험 지갑: 체인 모드로 만들어지면 연결을 거절한다", async () => {
  const w = new TrialWalletAdapter("chain");
  // WalletProvider의 onError(지갑 단추 옆 글)가 보이도록 error 이벤트로도 알린다
  const errors: string[] = [];
  w.on("error", (e) => errors.push(e.message));
  await assert.rejects(() => w.connect(), /데모 모드에서만/);
  assert.equal(w.publicKey, null);
  assert.deepEqual(errors, ["체험 지갑은 데모 모드에서만 써요"]);
});
