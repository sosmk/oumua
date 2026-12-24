// Assembles the platform service from its modules.
import { App, PlatformConfig } from "./app.js";
import { registerProjectRoutes } from "./projects.js";
import { registerAssistRoutes } from "./assist.js";
import { registerSiteRoutes } from "./site.js";
import { resolveMode, describeSandbox } from "./sandbox.js";
import { registerAdminRoutes } from "./admin.js";
import { registerMarketplaceRoutes } from "./marketplace.js";
import { registerBillingRoutes } from "./billing.js";
import { registerMail } from "./mail.js";
import { registerPlaygroundRoutes } from "./playground.js";
import { createPackageResolver, registerProjectPackageRoutes } from "./pkgfiles.js";
import { CloudManager, SecretBox } from "./cloud/manager.js";
import { registerCloudRoutes } from "./cloud/routes.js";
import { registerRegistryRoutes } from "./registry.js";
import { registerRunRoutes } from "./runner/routes.js";
import { RunnerService } from "./runner/service.js";

export interface Platform { app: App; projects: ReturnType<typeof registerProjectRoutes>; runner: RunnerService; mail: ReturnType<typeof registerMail>; cloud: CloudManager; cloudRoutes: ReturnType<typeof registerCloudRoutes>; sandbox: import("./sandbox.js").SandboxMode }

export function createPlatform(config: PlatformConfig): Platform {
  const app = new App(config);
  const projects = registerProjectRoutes(app);
  const sandbox = resolveMode(config.sandbox ?? "none");
  if (config.publicPlayground && sandbox === "none") throw new Error("refusing to start: OUMUA_PLAYGROUND_PUBLIC=1 requires OUMUA_SANDBOX=namespaces or container (and an independent review of that isolation)");
  // On a public server (HTTPS cookies), "auto" must not quietly fall back to running strangers' code unisolated.
  if (config.secureCookies && sandbox === "none" && config.sandbox !== "none" && !config.runnerPrefix) throw new Error("refusing to start: this machine has no working sandbox for user programs. Enable user namespaces or set OUMUA_SANDBOX=container (docs/security/HARDENING.md)");
  const runner = new RunnerService({ maxConcurrent: config.runnerConcurrency ?? 4, prefix: config.runnerPrefix, sandbox, containerImage: config.sandboxImage });
  const resolver = createPackageResolver(app);
  registerRunRoutes(app, runner, projects, { publicPlayground: config.publicPlayground ?? false, attachPackages: (files, userId) => resolver.attach(files, userId) });
  registerProjectPackageRoutes(app, resolver, (ctx, id) => projects.readFiles(ctx, id));
  registerRegistryRoutes(app);
  const env = config.env ?? ((n: string) => process.env[n]);
  const mail = registerMail(app, env);
  if (config.mailWorker !== false) mail.start();
  app.closers.push(() => mail.stop());
  const billing = registerBillingRoutes(app, env);
  app.hooks.planLimits = (id) => billing.planOf(id).limits;
  app.hooks.canDownload = (pkg, userId) => { const p = billing.productFor(pkg, userId); return !p || p.entitled; };
  registerMarketplaceRoutes(app, { createProject: (ctx, name, files) => projects.createFrom(ctx, name, files), productFor: billing.productFor, paidPackages: billing.paidPackages, earningsFor: billing.earningsFor });
  registerPlaygroundRoutes(app, { createProject: (ctx, name, files) => projects.createFrom(ctx, name, files), publicExecution: config.publicPlayground ?? false });
  const cloud = new CloudManager(app, new SecretBox(env("OUMUA_SECRETS_KEY")), { prefix: env("OUMUA_CLOUD_PREFIX")?.split(" ").filter(Boolean), sandbox, containerImage: config.sandboxImage });
  app.hooks.accountState = (id, active) => { if (active) void cloud.startOwnedBy(id); else cloud.stopOwnedBy(id); };
  app.closers.push(() => cloud.close());
  const cloudRoutes = registerCloudRoutes(app, { manager: cloud, resolver, readFiles: (ctx, id) => projects.readFiles(ctx, id), limitsFor: (id) => billing.planOf(id).limits, appsDomain: env("OUMUA_APPS_DOMAIN") || undefined, domainTarget: env("OUMUA_CLOUD_DOMAIN_TARGET") || undefined });
  const assist = registerAssistRoutes(app, env, { limitFor: (id) => billing.planOf(id).limits.assistTokensDaily });
  registerSiteRoutes(app, env, config.releasesDir ?? new URL("../../data/releases", import.meta.url).pathname);
  registerAdminRoutes(app, { runnerLoad: () => runner.load, aiStatus: assist.configStatus, publicPlayground: () => config.publicPlayground ?? false, isolation: () => describeSandbox(sandbox), health: { billing: billing.health, mail: mail.health, cloud: () => ({ running: cloud.runningCount(), secretsAvailable: cloud.secrets.available, isolation: describeSandbox(sandbox) }) } });
  return { app, projects, runner, mail, cloud, cloudRoutes, sandbox };
}
