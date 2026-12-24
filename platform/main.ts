// Entry point: `node dist/platform/main.js` (or `npm run platform`). Configuration comes from the environment;
// see platform/.env.example.
import * as fs from "node:fs";
import * as path from "node:path";
import { configFromEnv } from "./app.js";
import { createPlatform } from "./index.js";

const config = configFromEnv();
fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
const { app, cloud } = createPlatform(config);
const port = Number(process.env.OUMUA_PORT ?? 8787);
const host = process.env.OUMUA_HOST ?? "127.0.0.1";
app.listen(port, host).then((p) => {
  console.log(`OUMUA platform listening on http://${host}:${p}  (database: ${config.dbPath}, schema v${app.db.version()})`);
  void cloud.startAll().then(() => { const n = cloud.runningCount(); if (n) console.log(`OUMUA Cloud: ${n} app${n === 1 ? "" : "s"} running`); });
});
const stop = () => { void app.close().then(() => process.exit(0)); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
