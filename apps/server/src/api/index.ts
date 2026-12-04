import type { FastifyInstance } from "fastify";
import websocket from "@fastify/websocket";
import type { HealthResponse, ReplayControlRequest, ShipsResponse, WsServerMessage, ZonesResponse } from "@busan-voyage/shared";
import { pingDb } from "../db.js";
import { ReplayControlError, type Voyage } from "../voyage.js";

export interface ApiOptions {
  /** 리플레이를 못 읽었으면 null. 그때 선박·구역 경로는 503 */
  voyage?: Voyage | null;
  /** WS로 선박 상태를 보내는 간격(ms) */
  tickMs?: number;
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

  app.post<{ Body: ReplayControlRequest }>(
    "/api/replay",
    {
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
        const status = voyage.control(req.body ?? {});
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
