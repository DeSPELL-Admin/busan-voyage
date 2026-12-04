// 회차 입금·내 claim·Reserve 해제 거래(탐색기 링크)를 찾는다. 화면 숫자는 계정에서 읽고, 이것은 링크만 붙인다.
// node --test로 바로 돌도록 상대 import는 .ts까지 적는다.
//
// devnet 공용 RPC는 메서드마다 요청 수를 막는다(getTransaction 묶음 요청 안 항목이 429로 온다, DES-887).
// 그래서 (1) 거래 내용은 한 번만 하나씩 읽어 서명별로 기억하고, (2) 입금·claim·해제를 따로 찾아 하나가 실패해도
// 찾은 링크는 남기고, (3) 실패하면 까닭을 남기고 점점 늦게 다시 찾는다.
import { coder } from "@busan-voyage/client";
import type { Connection, Finality, PublicKey } from "@solana/web3.js";

type Rpc = Pick<Connection, "getSignaturesForAddress" | "getTransaction">;
interface Ev {
  name: string;
  data: Record<string, unknown>;
}

/** 빠진 링크를 같은 상태에서 다시 찾는 횟수(오류 없이 RPC 색인이 늦을 때) */
const MAX_HISTORY_RETRIES = 3;
/** 실패한 뒤 다시 찾기까지 기다리는 시간: 5초에서 두 배씩, 60초까지 */
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 60_000;

export interface HistoryInput {
  /** 찾은 상태를 가르는 값. 바뀌면 다시 찾는다 */
  key: string;
  /** claims를 찾을 지갑(없으면 null) */
  owner: string | null;
  rounds: readonly { round: number; address: PublicKey }[];
  /** 내 InvestorRecord(등록 안 했거나 지갑이 없으면 null). claimedThroughRound까지 받기 기록을 찾으면 다 찾은 것이다 */
  record: { address: PublicKey; claimedThroughRound: number } | null;
  reserve: PublicKey;
  totalReserveReleased: bigint;
}

export interface HistoryView {
  deposit: ReadonlyMap<number, string>;
  /** 이 지갑의 claim 거래와 그때 받아 간 회차 수, 오래된 것부터 */
  claims: readonly { sig: string; through: number }[];
  release?: string;
  /** 아직 찾는 중이거나 다시 찾을 예정 */
  searching: boolean;
  /** 마지막 찾기가 실패한 까닭(사람 말). 다음에 다시 찾는다 */
  error: string | null;
}

interface State {
  /** 다 찾은(또는 그만 찾기로 한) 상태 key. 빠진 링크가 있으면 비워 두어 다음 읽기에 또 찾는다 */
  key: string;
  /** claims를 찾은 지갑. 다른 지갑 화면에는 쓰지 않는다 */
  owner: string | null;
  retryKey?: string;
  retries: number;
  /** 연속 실패 횟수와 다음에 찾아도 되는 시각 */
  fails: number;
  nextTryAt: number;
  error: string | null;
  deposit: Map<number, string>;
  claims: { sig: string; through: number }[];
  release?: string;
}

/** 거래 로그의 Anchor 이벤트("Program data: …")를 읽는다 */
export function eventsOf(logs: readonly string[] | null | undefined): Ev[] {
  const out: Ev[] = [];
  for (const line of logs ?? []) {
    const m = /^Program data: (.+)$/.exec(line);
    if (!m) continue;
    try {
      const ev = coder.events.decode(m[1]!);
      if (ev) out.push({ name: ev.name, data: ev.data as Record<string, unknown> });
    } catch {
      // 다른 프로그램 데이터는 건너뛴다
    }
  }
  return out;
}

/**
 * 회차에 붙일 받기(claim) 거래. 그 회차를 받아 간 첫 claim이다.
 * 받을 배당이 없던 회차(미입금 등)는 claim이 지나가기만 했으니 링크를 붙이지 않는다(DES-887)
 */
export function claimTxFor(
  round: number,
  myPayout: bigint,
  claimedThroughRound: number | null,
  claims: readonly { sig: string; through: number }[],
): string | undefined {
  if (claimedThroughRound === null || round >= claimedThroughRound || myPayout <= 0n) return undefined;
  return claims.find((c) => c.through > round)?.sig;
}

/** 기록 찾기 오류를 화면 한 줄로 */
export function describeHistoryError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/\b429\b|too many requests/i.test(msg)) return "RPC 요청 한도에 걸렸어요(429).";
  if (/failed to fetch|fetch failed|network/i.test(msg)) return "RPC에 연결하지 못했어요.";
  return msg.length > 120 ? msg.slice(0, 120) + "…" : msg;
}

export function createTxHistory(connection: Rpc, commitment: Finality, now: () => number = Date.now) {
  let state: State | null = null;
  let job: Promise<void> | null = null;
  /** u64 이벤트 값(BN·number·bigint)을 bigint로 */
  const big = (v: unknown): bigint => {
    try {
      return BigInt(String(v));
    } catch {
      return 0n;
    }
  };
  /** 서명 → 이벤트. 거래 내용은 바뀌지 않아 한 번만 읽는다(아직 색인 안 된 거래는 기억하지 않는다) */
  const txEvents = new Map<string, Ev[]>();

  async function eventsFor(sig: string): Promise<Ev[] | null> {
    const hit = txEvents.get(sig);
    if (hit) return hit;
    const tx = await connection.getTransaction(sig, { commitment, maxSupportedTransactionVersion: 0 });
    if (!tx) return null;
    const evs = eventsOf(tx.meta?.logMessages);
    txEvents.set(sig, evs);
    return evs;
  }

  async function okSigs(address: PublicKey, limit: number) {
    return (await connection.getSignaturesForAddress(address, { limit }, commitment)).filter((s) => !s.err);
  }

  async function search(input: HistoryInput) {
    const prev = state;
    let error: unknown = null;
    const fail = (e: unknown) => {
      error ??= e;
    };

    // 1) 입금: 회차 PDA는 입금 거래가 만들고 다른 instruction은 건드리지 않는다. 가장 오래된 성공 거래가 입금이다
    const deposit = new Map(prev?.deposit ?? []);
    for (const r of input.rounds) {
      if (deposit.has(r.round)) continue;
      try {
        const first = (await okSigs(r.address, 5)).at(-1);
        if (first) deposit.set(r.round, first.signature);
      } catch (e) {
        fail(e);
        break; // 한도에 걸렸으면 이어서 부르지 않는다. 찾은 회차는 남긴다
      }
    }

    // 2) 내 claim: 이 지갑 것만. 지갑이 바뀌었거나 등록 기록이 없으면 비운다
    const sameOwner = prev?.owner === input.owner;
    let claims = sameOwner && input.record ? (prev?.claims ?? []) : [];
    if (input.record && !error) {
      try {
        const sigs = (await okSigs(input.record.address, 50)).reverse(); // 오래된 것부터
        const found: State["claims"] = [];
        for (const s of sigs) {
          const evs = await eventsFor(s.signature);
          for (const ev of evs ?? []) {
            if (ev.name === "dividendClaimed" && typeof ev.data.claimedThroughRound === "number") {
              found.push({ sig: s.signature, through: ev.data.claimedThroughRound });
            }
          }
        }
        claims = found;
      } catch (e) {
        fail(e);
      }
    }

    // 3) Reserve 해제: reserve 금고를 건드린 거래 중 입금이 아닌 것을 최신부터 본다.
    //    찾은 해제 금액의 합이 풀린 누계와 같아야 다 찾은 것이다(새 해제가 아직 색인 안 됐으면 옛 해제만 보인다)
    let release = prev?.release;
    let releasedFound = 0n;
    if (input.totalReserveReleased > 0n && !error) {
      try {
        const deposits = new Set(deposit.values());
        let newest: string | undefined;
        for (const s of await okSigs(input.reserve, 20)) {
          if (deposits.has(s.signature)) continue;
          for (const ev of (await eventsFor(s.signature)) ?? []) {
            if (ev.name !== "reserveReleased") continue;
            newest ??= s.signature;
            releasedFound += big(ev.data.amount);
          }
        }
        if (newest) release = newest;
      } catch (e) {
        fail(e);
      }
    }

    const claimedThrough = Math.max(0, ...claims.map((c) => c.through));
    const complete =
      input.rounds.every((r) => deposit.has(r.round)) &&
      releasedFound >= input.totalReserveReleased &&
      (!input.record || claimedThrough >= input.record.claimedThroughRound);
    // 오류 없이 빠진 링크(색인이 늦음)는 같은 상태에서 MAX_HISTORY_RETRIES번 뒤에 그만 찾는다.
    // 오류로 빠졌으면 그 횟수에 넣지 않고, 그만두지 않고 점점 늦게 다시 찾는다
    const sameKey = prev?.retryKey === input.key;
    const retries = complete ? 0 : error ? (sameKey ? prev.retries : 0) : sameKey ? prev.retries + 1 : 1;
    const giveUp = !error && retries >= MAX_HISTORY_RETRIES;
    const fails = error ? (prev?.fails ?? 0) + 1 : 0;
    state = {
      key: (complete && !error) || giveUp ? input.key : "",
      owner: input.owner,
      retryKey: input.key,
      retries,
      fails,
      nextTryAt: error ? now() + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (fails - 1)) : 0,
      error: error ? describeHistoryError(error) : null,
      deposit,
      claims,
      release,
    };
  }

  return {
    /** 상태가 바뀌었고 기다릴 때가 지났으면 뒤에서 찾기 시작한다. 지금까지 찾은 것을 돌려준다(이번 찾기를 기다리지 않음) */
    read(input: HistoryInput): HistoryView {
      const due = state?.key !== input.key;
      // 늦춤은 같은 지갑일 때만. 지갑을 바꾸면 그 지갑 기록을 바로 찾는다
      const waitUntil = state && state.owner === input.owner ? state.nextTryAt : 0;
      if (due && !job && now() >= waitUntil) {
        job = search(input)
          .catch((e) => {
            // search는 구역마다 오류를 잡는다. 여기 오는 것은 예상 밖 오류라 까닭만 남기고 다음에 다시 찾는다
            const base: State = state ?? { key: "", owner: null, retries: 0, fails: 0, nextTryAt: 0, error: null, deposit: new Map(), claims: [] };
            const fails = base.fails + 1;
            state = {
              ...base,
              key: "",
              fails,
              nextTryAt: now() + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (fails - 1)),
              error: describeHistoryError(e),
            };
          })
          .finally(() => {
            job = null;
          });
      }
      const s = state;
      return {
        deposit: s?.deposit ?? new Map(),
        // 다른 지갑으로 찾은 claim 기록은 쓰지 않는다(지갑을 바꾼 바로 뒤, 새 기록을 찾는 동안)
        claims: s && s.owner === input.owner ? s.claims : [],
        release: s?.release,
        searching: due,
        error: s?.error ?? null,
      };
    },
    /** 시험용: 지금 도는 찾기가 끝날 때까지 기다린다 */
    async settle() {
      while (job) await job;
    },
  };
}
