#!/usr/bin/env node
// 운영자 리스료 입금(3분 데모 4·5·6단계). 운영 콘솔 대신 쓴다. devnet과 로컬 validator만 받는다.
//
//   node scripts/operator-deposit.mjs <normal|late|missed> --lease <leaseAsset> --url <devnet|localnet|RPC 주소> \
//     [--keypair <운영자 키파일>] [--amount <USDC>] [--round <n>] [--dry-run]
//
//   normal  정상 입금: 선사가 마감 하루 전에 냈다고 적는다(이미 지난 마감이 아니면 지금 시각). 100% 배당
//   late    지연 입금: 마감 + 유예(7일) + 2일에 냈다고 적는다(아직 그 전이면 지금 시각). 70% 배당, 30% Reserve
//   missed  미입금: 금액 0. 블록 시계가 마감 + 유예를 넘긴 회차에만 적힌다
//
// 회차는 리스의 다음 회차(nextRound)로 정해진다. 한 번 적은 회차는 되돌릴 수 없다. --dry-run은 보내지 않고 계획만 보여 준다.
// --round <n>을 주면 다음 회차가 n일 때만 보낸다. 확인이 늦어 다시 돌릴 때 다음 회차를 잘못 적지 않게 막는다.
// 키: --keypair, 없으면 ANCHOR_WALLET, 없으면 ~/.config/solana/id.json(solana-keygen JSON). 키는 경로로만 받고 내용을 출력하지 않는다.
// 클러스터: 이름·주소에 mainnet이 들어가거나 제네시스가 메인넷이면 거래 전에 멈춘다. 루프백이 아닌 주소는 devnet 제네시스여야 한다.
// 먼저 `pnpm -r build`로 packages/client/dist를 만든다.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SYSVAR_CLOCK_PUBKEY, Transaction } from "@solana/web3.js";

import * as sdk from "../packages/client/dist/index.js";

export const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
export const TESTNET_GENESIS = "4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY";
const DAY = 86_400;
const KINDS = ["normal", "late", "missed"];
const KIND_LABEL = { normal: "정상", late: "지연", missed: "미입금" };
const USAGE =
  "쓰는 법: node scripts/operator-deposit.mjs <normal|late|missed> --lease <leaseAsset> --url <devnet|localnet|RPC 주소> [--keypair <키파일>] [--amount <USDC>] [--round <n>] [--dry-run]";

/** 명령줄을 읽는다. 잘못되면 쓰는 법을 붙여 던진다. */
export function parseCli(argv, env = process.env) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        lease: { type: "string" },
        url: { type: "string", short: "u" },
        keypair: { type: "string", short: "k" },
        amount: { type: "string" },
        round: { type: "string" },
        "dry-run": { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (e) {
    throw new Error(`${e.message}\n${USAGE}`);
  }
  const { values, positionals } = parsed;
  if (values.help) return { help: true };
  const [kind, ...rest] = positionals;
  if (!KINDS.includes(kind) || rest.length > 0) throw new Error(`입금 종류는 normal·late·missed 중 하나예요.\n${USAGE}`);
  if (!values.lease) throw new Error(`--lease <리스 자산 주소>가 필요해요(anchor migrate 출력의 leaseAsset).\n${USAGE}`);
  if (!values.url) throw new Error(`--url <devnet|localnet|RPC 주소>가 필요해요.\n${USAGE}`);
  if (kind === "missed" && values.amount !== undefined) throw new Error("미입금(missed)은 금액이 0이라 --amount를 받지 않아요.");
  let lease;
  try {
    lease = new PublicKey(values.lease);
  } catch {
    throw new Error(`--lease가 솔라나 주소가 아니에요: ${values.lease}`);
  }
  let expectRound;
  if (values.round !== undefined) {
    if (!/^\d+$/.test(values.round)) throw new Error(`--round는 0 이상의 정수예요: ${values.round}`);
    expectRound = Number(values.round);
  }
  return {
    help: false,
    expectRound,
    kind,
    lease,
    rpcUrl: resolveRpcUrl(values.url),
    keypairPath: resolveKeypairPath(values.keypair ?? env.ANCHOR_WALLET),
    amount: kind === "missed" ? 0n : parseUsdc(values.amount ?? "30000"),
    dryRun: values["dry-run"] === true,
  };
}

/** devnet·localnet 이름은 기본 주소로 바꾼다. mainnet이 들어간 이름·주소는 바로 거절한다. */
export function resolveRpcUrl(raw) {
  const value = raw.trim();
  if (/mainnet/i.test(value)) throw new Error("메인넷에는 입금하지 않아요(devnet·로컬 validator만).");
  if (value === "devnet") return "https://api.devnet.solana.com";
  if (value === "localnet" || value === "localhost") return "http://127.0.0.1:8899";
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`--url은 devnet, localnet 또는 http(s) 주소예요: ${value}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`--url은 http(s) 주소예요: ${value}`);
  return url.toString();
}

export function resolveKeypairPath(raw) {
  const value = raw?.trim() || "~/.config/solana/id.json";
  return path.resolve(value.startsWith("~/") ? path.join(homedir(), value.slice(2)) : value);
}

export function isLoopback(rpcUrl) {
  const host = new URL(rpcUrl).hostname;
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

/**
 * 제네시스 해시로 망을 확인한다. 메인넷이면, 루프백이어도 testnet이면(로컬 프록시 뒤), 루프백이 아닌데 devnet이 아니면 던진다.
 */
export function assertAllowedCluster(rpcUrl, genesisHash) {
  if (genesisHash === MAINNET_GENESIS) throw new Error("이 RPC는 메인넷이에요. 아무것도 보내지 않고 멈춰요.");
  if (genesisHash === TESTNET_GENESIS) throw new Error("이 RPC는 testnet이에요. devnet과 로컬 validator만 받아요.");
  if (isLoopback(rpcUrl)) return "로컬 validator";
  if (genesisHash !== DEVNET_GENESIS) {
    throw new Error(`devnet이 아닌 망이에요(제네시스 ${genesisHash}). devnet과 로컬 validator만 받아요.`);
  }
  return "devnet";
}

/** "1.5" → 1_500_000 (USDC 소수 6자리). 0보다 커야 한다. */
export function parseUsdc(raw) {
  // 쉼표는 세 자리 구분으로만 받는다("30,00" 같은 오타는 거절)
  const match = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,6}))?$/.exec(raw.trim());
  if (!match) throw new Error(`--amount는 소수 6자리까지의 USDC 금액이에요(쉼표는 세 자리마다): ${raw}`);
  const units = BigInt(match[1].replaceAll(",", "")) * 1_000_000n + BigInt((match[2] ?? "").padEnd(6, "0"));
  if (units === 0n) throw new Error("--amount는 0보다 커야 해요. 미입금은 missed로 적어요.");
  return units;
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** base58(솔라나 서명·주소 표기). 서명을 보내기 전에 찍으려고 쓴다. */
export function base58(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

export const formatUsdc = (units) => {
  const whole = (units / 1_000_000n).toLocaleString("en-US");
  const frac = (units % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return `${whole}${frac ? `.${frac}` : ""} USDC`;
};

const iso = (ts) => new Date(ts * 1000).toISOString().replace(".000Z", "Z");

/**
 * 키파일(solana-keygen JSON 배열 64바이트)을 읽는다. 오류 글에 파일 내용을 넣지 않는다
 * (JSON.parse 오류는 내용 일부를 보여 주므로 그대로 내보내지 않는다).
 */
export function loadKeypair(file, read = readFileSync) {
  let text;
  try {
    text = read(file, "utf8");
  } catch (e) {
    throw new Error(`키파일을 열지 못했어요: ${file} (${e.code ?? "읽기 실패"})`);
  }
  let bytes;
  try {
    bytes = JSON.parse(text);
  } catch {
    throw new Error(`키파일 형식이 아니에요(solana-keygen JSON 배열이어야 해요): ${file}`);
  }
  if (!Array.isArray(bytes) || bytes.length !== 64 || !bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) {
    throw new Error(`키파일 형식이 아니에요(64바이트 배열이어야 해요): ${file}`);
  }
  try {
    return Keypair.fromSecretKey(Uint8Array.from(bytes));
  } catch {
    throw new Error(`키파일의 키가 올바르지 않아요: ${file}`);
  }
}

/**
 * 다음 회차에 적을 값을 정한다. 프로그램이 거절할 조건(회차 끝, 미래 입금 시각, 이른 미입금)은 보내기 전에 막는다.
 * 청약 0(NoTokensSold)은 계획은 세우되 blocker로 돌려준다(--dry-run은 촬영 전, 청약 전에도 계획을 보여 준다).
 * now는 블록 시계(유닉스 초)다.
 */
export function planDeposit(lease, kind, amount, now, expectRound) {
  const round = lease.nextRound;
  if (expectRound !== undefined && expectRound !== round) {
    throw new Error(
      `리스의 다음 회차는 #${round}인데 --round ${expectRound}를 받았어요. 앞 실행이 이미 기록됐는지 탐색기에서 보고, 맞는 회차로 다시 돌리세요.`,
    );
  }
  if (round >= lease.totalRounds) throw new Error(`리스 기간이 끝났어요(${lease.totalRounds}회차 모두 기록됨).`);
  const due = sdk.dueTs(lease, round);
  const lateAfter = due + lease.lateGracePeriodSecs;
  let paidAt;
  if (kind === "normal") {
    paidAt = Math.min(due - DAY, now);
  } else if (kind === "late") {
    // 유예가 끝나고 이틀 뒤(유예 7일이면 마감 9일 뒤, e2e depositNext와 같다). 아직 그 전이면 지금 시각
    paidAt = Math.min(lateAfter + 2 * DAY, now);
    if (paidAt <= lateAfter) {
      throw new Error(`회차 #${round}은 아직 지연으로 적을 수 없어요. 마감 ${iso(due)} + 유예(${iso(lateAfter)})가 지나야 해요.`);
    }
  } else {
    if (now <= lateAfter) {
      throw new Error(`회차 #${round}은 아직 미입금으로 적을 수 없어요. 마감 + 유예(${iso(lateAfter)})가 지나야 해요.`);
    }
    paidAt = 0;
  }
  const status = kind === "missed" ? "missed" : sdk.previewRoundStatus(lease, round, paidAt);
  if (status !== kind) throw new Error(`계산한 판정(${status})이 요청(${kind})과 달라요. 리스 규칙을 확인하세요.`);
  const split = sdk.splitPayment(lease, amount, status);
  const blocker = lease.tokensSold === 0n ? "아직 청약된 SBL이 없어요. 투자자가 먼저 청약해야 입금을 적을 수 있어요." : null;
  return { round, due, paidAt, amount, status, ...split, blocker };
}

function explorerTx(signature, rpcUrl, cluster) {
  const base = `https://explorer.solana.com/tx/${signature}`;
  return cluster === "devnet" ? `${base}?cluster=devnet` : `${base}?cluster=custom&customUrl=${encodeURIComponent(rpcUrl)}`;
}

async function main(argv) {
  const cli = parseCli(argv);
  if (cli.help) {
    console.log(USAGE);
    return;
  }

  const conn = new Connection(cli.rpcUrl, "confirmed");
  const cluster = assertAllowedCluster(cli.rpcUrl, await conn.getGenesisHash());
  const operator = loadKeypair(cli.keypairPath);

  const program = await conn.getAccountInfo(sdk.LEASE_MONITOR_PROGRAM_ID, "confirmed");
  if (!program?.executable) throw new Error(`lease_monitor 프로그램(${sdk.LEASE_MONITOR_PROGRAM_ID.toBase58()})이 이 망에 없어요.`);
  const lease = await sdk.fetchLeaseAsset(conn, cli.lease, "confirmed");
  if (!lease) throw new Error(`리스 자산을 찾지 못했어요: ${cli.lease.toBase58()}`);
  if (!lease.authority.equals(operator.publicKey)) {
    throw new Error(`키파일 지갑(${operator.publicKey.toBase58()})이 이 리스의 운영자(${lease.authority.toBase58()})가 아니에요.`);
  }

  const now = await chainNow(conn);
  const plan = planDeposit(lease, cli.kind, cli.amount, now, cli.expectRound);
  if (plan.blocker && !cli.dryRun) throw new Error(plan.blocker);

  // 미입금도 프로그램이 운영자 USDC 계좌(민트·소유자)를 요구한다
  const authorityUsdc = sdk.getAssociatedTokenAddress(lease.usdcMint, operator.publicKey, sdk.TOKEN_PROGRAM_ID);
  if (!(await conn.getAccountInfo(authorityUsdc, "confirmed"))) {
    throw new Error(`운영자 USDC 계좌가 없어요: ${authorityUsdc.toBase58()} (민트 ${lease.usdcMint.toBase58()}). spl-token create-account로 만들고 USDC를 넣으세요.`);
  }
  if (plan.amount > 0n) {
    const balance = BigInt((await conn.getTokenAccountBalance(authorityUsdc, "confirmed")).value.amount);
    if (balance < plan.amount) {
      throw new Error(`운영자 USDC가 모자라요: ${formatUsdc(balance)} < ${formatUsdc(plan.amount)} (계좌 ${authorityUsdc.toBase58()})`);
    }
  }
  const lamports = await conn.getBalance(operator.publicKey, "confirmed");
  if (lamports < 0.01 * LAMPORTS_PER_SOL) throw new Error(`운영자 SOL이 모자라요(회차 계정 임대료·수수료): ${lamports / LAMPORTS_PER_SOL} SOL`);

  console.log(`망: ${cluster} (${new URL(cli.rpcUrl).host})`);
  console.log(`운영자: ${operator.publicKey.toBase58()}`);
  console.log(`리스: ${lease.address.toBase58()} · ${lease.vesselName} · 기록된 회차 ${lease.nextRound}/${lease.totalRounds}`);
  console.log(`회차 #${plan.round} · ${KIND_LABEL[plan.status]} · 마감 ${iso(plan.due)}${plan.paidAt ? ` · 선사 입금 ${iso(plan.paidAt)}` : ""}`);
  console.log(`금액 ${formatUsdc(plan.amount)} → 배당 ${formatUsdc(plan.toDividend)} · Reserve ${formatUsdc(plan.toReserve)}`);

  if (cli.dryRun) {
    console.log(`--dry-run: 보내지 않았어요.${plan.blocker ? ` 지금 보내면 거절돼요: ${plan.blocker}` : ""}`);
    return;
  }

  // 서명을 확인 전에 먼저 보여 준다. 확인이 시간 초과로 끝나도 거래는 들어갔을 수 있다
  const ix = sdk.depositLeasePaymentIx({ lease, round: plan.round, amount: plan.amount, paidAt: plan.paidAt, authorityUsdc });
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: operator.publicKey, blockhash, lastValidBlockHeight }).add(ix);
  tx.sign(operator);
  // 서명은 보내기 전에 정해진다. 보내기·확인 어느 쪽이 오류로 끝나도 거래는 들어갔을 수 있다
  const signature = base58(tx.signature);
  console.log(`서명: ${signature}`);
  console.log(`탐색기: ${explorerTx(signature, cli.rpcUrl, cluster)}`);
  const unsure = (e) =>
    new Error(
      `${e instanceof Error ? e.message : e}\n거래가 들어갔을 수 있어요. 위 탐색기 링크를 먼저 보고, ` +
        `다시 돌릴 때는 --round ${plan.round}를 붙이세요(이미 기록됐으면 멈춰요).`,
      { cause: e },
    );
  try {
    await conn.sendRawTransaction(tx.serialize(), { preflightCommitment: "confirmed" });
  } catch (e) {
    // 사전 시뮬레이션 실패(프로그램 거절)는 거래가 들어가지 않은 것이다. 로그를 그대로 보여 준다
    if (Array.isArray(e?.logs)) throw e;
    throw unsure(e);
  }
  console.log("보냄. 확인을 기다려요…");
  let result;
  try {
    result = await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  } catch (e) {
    throw unsure(e);
  }
  if (result.value.err) throw new Error(`거래가 실패했어요: ${JSON.stringify(result.value.err)}`);
  const [recorded] = await sdk.fetchPaymentRounds(conn, lease.address, plan.round + 1, "confirmed").then((rs) => rs.filter((r) => r.round === plan.round));
  if (!recorded) {
    console.log(`확인은 됐지만 회차 #${plan.round} 기록을 아직 읽지 못했어요. 탐색기 링크로 확인하세요.`);
  } else {
    console.log(`기록됨: 회차 #${recorded.round} ${KIND_LABEL[recorded.status]} · 배당 ${formatUsdc(recorded.toDividend)} · Reserve ${formatUsdc(recorded.toReserve)} · 연속 정상 ${recorded.consecutiveNormal}`);
  }
}

/**
 * 프로그램이 쓰는 Clock 시스템 계정의 unix_timestamp(오프셋 32, i64).
 * getBlockTime은 부하 분산된 RPC에서 슬롯이 없다고 던질 수 있고, 로컬 시계는 체인보다 빠를 수 있어 쓰지 않는다.
 */
async function chainNow(conn) {
  const info = await conn.getAccountInfo(SYSVAR_CLOCK_PUBKEY, "confirmed");
  if (!info || info.data.length < 40) throw new Error("체인 시계(Clock 시스템 계정)를 읽지 못했어요. RPC를 확인하세요.");
  return Number(info.data.readBigInt64LE(32));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    if (Array.isArray(e?.logs)) console.error(e.logs.join("\n"));
    process.exitCode = 1;
  });
}
