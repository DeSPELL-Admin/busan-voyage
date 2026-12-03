import { buildApp } from "./app.js";
import { closeDb } from "./db.js";

const port = Number(process.env.PORT ?? 4000);
const app = await buildApp();

const shutdown = async () => {
  await app.close();
  await closeDb();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ port, host: "0.0.0.0" });
