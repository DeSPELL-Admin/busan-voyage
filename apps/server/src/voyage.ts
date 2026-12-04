// 리플레이를 재생하며 선박별 지금 상태(위치·ECA·게이지)를 낸다. 메모리에서만 돈다(DB 안 씀).
import type { AisFix, ReplayControlRequest, ReplayStatus, ShipState, ShipTrackResponse, TrackPoint, ZonesResponse } from "@busan-voyage/shared";
import { ReplayClock } from "./ais/clock.js";
import { shipGauge } from "./coverage/index.js";
import { findZone } from "./zones/index.js";
import type { ReplayConfig, ShipConfig } from "./config.js";

interface Fix extends AisFix {
  ms: number;
}

interface Track {
  ship: ShipConfig;
  fixes: Fix[];
}

export class ReplayControlError extends Error {}

export class Voyage {
  readonly zones: ZonesResponse;
  readonly clock: ReplayClock;
  readonly maxSpeed: number;
  #tracks: Track[];

  constructor(o: { zones: ZonesResponse; fixes: AisFix[]; ships: ShipConfig[]; replay: ReplayConfig; wallNow?: () => number }) {
    this.zones = o.zones;
    this.maxSpeed = o.replay.maxSpeed;
    // 설정에 있는 선박만 재생한다. 녹화본의 다른 배는 버린다
    this.#tracks = o.ships
      .map((ship) => ({
        ship,
        fixes: o.fixes
          .filter((f) => f.mmsi === ship.mmsi)
          .map((f) => ({ ...f, ms: Date.parse(f.t) }))
          .sort((a, b) => a.ms - b.ms),
      }))
      .filter((t) => t.fixes.length > 0);
    if (!this.#tracks.length) throw new Error("리플레이에 설정 선박의 위치가 하나도 없다");
    // 선박별로 정렬돼 있으니 처음·끝 점만 본다(전체를 펼치면 긴 녹화본에서 스택이 넘친다)
    const startMs = Math.min(...this.#tracks.map((t) => t.fixes[0]!.ms));
    const endMs = Math.max(...this.#tracks.map((t) => t.fixes[t.fixes.length - 1]!.ms));
    this.clock = new ReplayClock({
      startMs,
      // 보고가 한 시각뿐이어도 그 자리에 선 배로 보이게 1ms 길이를 준다
      endMs: Math.max(endMs, startMs + 1),
      speed: o.replay.speed,
      loop: o.replay.loop,
      wallNow: o.wallNow,
    });
  }

  status(): ReplayStatus {
    const now = this.clock.nowMs();
    return {
      now: new Date(now).toISOString(),
      start: new Date(this.clock.startMs).toISOString(),
      end: new Date(this.clock.endMs).toISOString(),
      speed: this.clock.speed,
      loop: this.clock.loop,
      ended: this.clock.ended,
      progress: (now - this.clock.startMs) / this.clock.duration,
    };
  }

  ships(): ShipState[] {
    const now = this.clock.nowMs();
    return this.#tracks.map((t) => this.#state(t, now));
  }

  ship(id: string): ShipState | null {
    const t = this.#tracks.find((x) => x.ship.id === id);
    return t ? this.#state(t, this.clock.nowMs()) : null;
  }

  track(id: string, range: "past" | "all"): ShipTrackResponse | null {
    const t = this.#tracks.find((x) => x.ship.id === id);
    if (!t) return null;
    const now = this.clock.nowMs();
    const point = (f: { t: string; lon: number; lat: number }): TrackPoint => ({
      t: f.t, lon: f.lon, lat: f.lat, inEca: findZone(this.zones, f.lon, f.lat) !== null,
    });
    let points: TrackPoint[];
    if (range === "all") {
      points = t.fixes.map(point);
    } else {
      const past = t.fixes.filter((f) => f.ms <= now);
      points = past.map(point);
      // 마지막 보고와 지금 사이의 보간 위치를 끝에 붙인다(지금이 보고 시각과 같으면 붙이지 않는다)
      const cur = this.#state(t, now);
      const lastMs = past[past.length - 1]?.ms;
      if (!cur.arrived && lastMs !== undefined && now > lastMs) points.push(point({ t: cur.at, lon: cur.lon, lat: cur.lat }));
    }
    return { id, now: new Date(now).toISOString(), range, points };
  }

  control(req: ReplayControlRequest): ReplayStatus {
    if (req.speed !== undefined) {
      if (!(Number.isFinite(req.speed) && req.speed > 0 && req.speed <= this.maxSpeed)) {
        throw new ReplayControlError(`speed는 0보다 크고 ${this.maxSpeed} 이하`);
      }
      this.clock.setSpeed(req.speed);
    }
    if (req.loop !== undefined) this.clock.setLoop(req.loop);
    if (req.restart) this.clock.restart();
    return this.status();
  }

  #state(t: Track, now: number): ShipState {
    const { ship, fixes } = t;
    const first = fixes[0]!;
    const last = fixes[fixes.length - 1]!;
    let pos: { lon: number; lat: number; sog: number | null; cog: number | null; ms: number };
    let arrived = false;
    if (now <= first.ms) {
      pos = { ...first, ms: first.ms };
    } else if (now >= last.ms) {
      pos = { ...last, ms: last.ms };
      arrived = true;
    } else {
      const i = lastIndexAtOrBefore(fixes, now);
      const a = fixes[i]!;
      const b = fixes[i + 1]!;
      const f = (now - a.ms) / (b.ms - a.ms);
      pos = { lon: a.lon + (b.lon - a.lon) * f, lat: a.lat + (b.lat - a.lat) * f, sog: a.sog, cog: a.cog, ms: now };
    }
    const zone = findZone(this.zones, pos.lon, pos.lat);
    const inEca = zone !== null;
    return {
      id: ship.id, name: ship.name, code: ship.code, imo: ship.imo, mmsi: ship.mmsi, from: ship.from, to: ship.to,
      lon: round(pos.lon, 5), lat: round(pos.lat, 5), sogKn: pos.sog, cogDeg: pos.cog,
      at: new Date(pos.ms).toISOString(),
      inEca, zoneId: zone?.properties.id ?? null, zoneName: zone?.properties.name ?? null,
      ...shipGauge(ship, inEca),
      arrived,
    };
  }
}

/** fixes[i].ms <= ms 인 가장 큰 i. fixes[0].ms <= ms < 끝 이라고 본다 */
function lastIndexAtOrBefore(fixes: Fix[], ms: number): number {
  let lo = 0;
  let hi = fixes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (fixes[mid]!.ms <= ms) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
