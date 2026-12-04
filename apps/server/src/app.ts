import Fastify, { type FastifyInstance } from "fastify";
import { registerApi } from "./api/index.js";

export async function buildApp(opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? true });
  await registerApi(app);
  return app;
}
