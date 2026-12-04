import Fastify, { type FastifyInstance } from "fastify";
import { registerApi, type ApiOptions } from "./api/index.js";

export async function buildApp(opts: { logger?: boolean } & ApiOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? true });
  await registerApi(app, opts);
  return app;
}
