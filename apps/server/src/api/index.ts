import type { FastifyInstance } from "fastify";
import { createHash, timingSafeEqual } from "node:crypto";
import websocket from "@fastify/websocket";
import type { HealthResponse, ReplayControlRequest, ShipsResponse, WsServerMessage, ZonesResponse } from "@busan-voyage/shared";
import { pingDb } from "../db.js";
import { ReplayControlError, type Voyage } from "../voyage.js";

export interface ApiOptions {
  /** 리플레이를 못 읽었으면 null. 그때 선박·구역 경로는 503 */
  voyage?: Voyage | null;
  /** WS로 선박 상태를 보내는 간격(ms) */
  tickMs?: number;
  /**
   * POST /api/replay(배속·처음부터)는 모든 접속자의 리플레이를 바꾼다.
   * 값이 있으면 `Authorization: Bearer <값>`이 맞아야 한다. 없으면 trustLoopback일 때 루프백만, 아니면 모두 거절.
   */
  replayControlToken?: string;
  /**
   * 토큰 없이 루프백 접속을 믿는다(로컬 개발용). 같은 기계의 역프록시 뒤에서는 모든 요청이 루프백으로
   * 보이므로 켜지 않는다.
   */
  trustLoopback?: boolean;
}

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const sha = (s: string) => createHash("sha256").update(s).digest();

/** 길이가 달라도 시간이 새지 않게 해시끼리 비교 */
export function bearerMatches(header: string | undefined, token: string): boolean {
  const m = /^Bearer (.+)$/.exec(header ?? "");
  return !!m && timingSafeEqual(sha(m[1]!), sha(token));
}

const NO_REPLAY = { error: "replay_unavailable", message: "리플레이 데이터를 읽지 못했다(서버 로그 확인)" };

/** 모든 REST 경로는 /api 아래. caddy가 /api/*를 서버로 넘긴다. */
export async function registerApi(app: FastifyInstance, opts: ApiOptions = {}): Promise<void> {
  const voyage = opts.voyage ?? null;

  app.get("/api/health", async (): Promise<HealthResponse> => {
    const dbUp = await pingDb();
    return { ok: true, db: dbUp ? "up" : "down" };
  });

  app.get("/api/zones", async (_req, reply): Promise<ZonesResponse | typeof NO_REPLAY> => {
    if (!voyage) return reply.code(503).send(NO_REPLAY);
    return voyage.zones;
  });

  app.get("/api/ships", async (_req, reply): Promise<ShipsResponse | typeof NO_REPLAY> => {
    if (!voyage) return reply.code(503).send(NO_REPLAY);
    return { replay: voyage.status(), ships: voyage.ships() };
  });

  app.get<{ Params: { id: string } }>("/api/ships/:id", async (req, reply) => {
    if (!voyage) return reply.code(503).send(NO_REPLAY);
    const ship = voyage.ship(req.params.id);
    if (!ship) return reply.code(404).send({ error: "ship_not_found" });
    return ship;
  });

  app.get<{ Params: { id: string }; Querystring: { range?: "past" | "all" } }>(
    "/api/ships/:id/track",
    { schema: { querystring: { type: "object", properties: { range: { type: "string", enum: ["past", "all"] } } } } },
    async (req, reply) => {
      if (!voyage) return reply.code(503).send(NO_REPLAY);
      const track = voyage.track(req.params.id, req.query.range ?? "past");
      if (!track) return reply.code(404).send({ error: "ship_not_found" });
      return track;
    },
  );

  app.get("/api/replay", async (_req, reply) => {
    if (!voyage) return reply.code(503).send(NO_REPLAY);
    return voyage.status();
  });

  const CONTROL_KEYS = new Set(["speed", "restart", "loop"]);
  app.post<{ Body: ReplayControlRequest }>(
    "/api/replay",
    {
      // 권한은 본문 검사보다 먼저 본다(권한 없는 요청에 400 대신 401/403)
      onRequest: async (req, reply) => {
        const token = opts.replayControlToken;
        const allowed = token
          ? bearerMatches(req.headers.authorization, token)
          : opts.trustLoopback === true && LOOPBACK.has(req.socket.remoteAddress ?? "");
        if (!allowed) return reply.code(token ? 401 : 403).send({ error: "replay_control_forbidden" });
      },
      // 본문이 없으면 {}(상태만), 모르는 필드는 400. Fastify 기본 Ajv는 모르는 필드를 조용히 지우기 때문
      preValidation: async (req, reply) => {
        if (req.body === undefined || req.body === null) req.body = {};
        if (typeof req.body === "object" && !Array.isArray(req.body)) {
          const unknown = Object.keys(req.body).filter((k) => !CONTROL_KEYS.has(k));
          if (unknown.length) return reply.code(400).send({ error: "bad_request", message: `모르는 필드: ${unknown.join(", ")}` });
        }
      },
      schema: {
        body: {
          type: "object",
          additionalProperties: false,
          properties: { speed: { type: "number" }, restart: { type: "boolean" }, loop: { type: "boolean" } },
        },
      },
    },
    async (req, reply) => {
      if (!voyage) return reply.code(503).send(NO_REPLAY);
      try {
        const status = voyage.control(req.body);
        broadcast();
        return status;
      } catch (e) {
        if (e instanceof ReplayControlError) return reply.code(400).send({ error: "bad_request", message: e.message });
        throw e;
      }
    },
  );

  // WS: 접속하면 snapshot, 그 뒤 tickMs마다 ships
  await app.register(websocket);
  const message = (type: WsServerMessage["type"]): string | null =>
    voyage ? JSON.stringify({ type, replay: voyage.status(), ships: voyage.ships() } satisfies WsServerMessage) : null;

  function broadcast(): void {
    const clients = app.websocketServer?.clients;
    if (!clients?.size) return;
    const data = message("ships");
    if (!data) return;
    for (const c of clients) if (c.readyState === c.OPEN) c.send(data);
  }

  app.register(async (scope) => {
    scope.get("/api/ws", { websocket: true }, (socket) => {
      const data = message("snapshot");
      if (!data) {
        socket.close(1011, "replay_unavailable");
        return;
      }
      socket.send(data);
    });
  });

  const timer = setInterval(broadcast, opts.tickMs ?? 1000);
  timer.unref();
  app.addHook("onClose", async () => clearInterval(timer));
}
