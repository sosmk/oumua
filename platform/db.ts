// Database access and versioned migrations (SQLite via node:sqlite; schema kept Postgres-portable:
// TEXT ids, ISO timestamps, explicit constraints, no SQLite-only types in columns).
import { DatabaseSync, StatementSync } from "node:sqlite";

export type Row = Record<string, unknown>;

export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  {
    version: 1, name: "accounts_orgs_projects_registry", sql: `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  email_verified_at TEXT,
  platform_role TEXT NOT NULL DEFAULT 'developer' CHECK (platform_role IN ('owner','admin','support','moderator','developer','finance')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  notify_json TEXT NOT NULL DEFAULT '{"security":true,"product":false,"packages":true}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                -- sha256 of the cookie token
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT ''
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE auth_tokens (
  id TEXT PRIMARY KEY,                -- sha256 of the emailed token
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('verify_email','reset_password')),
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX auth_tokens_user ON auth_tokens(user_id, kind);
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT 'all',
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX api_keys_user ON api_keys(user_id);
CREATE TABLE orgs (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE memberships (
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','member','viewer')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (org_id, user_id)
);
CREATE INDEX memberships_user ON memberships(user_id);
CREATE TABLE invites (
  id TEXT PRIMARY KEY,                -- sha256 of the emailed token
  org_id TEXT NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('admin','member','viewer')),
  invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  owner_org_id TEXT REFERENCES orgs(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','unlisted','public')),
  forked_from TEXT REFERENCES projects(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((owner_user_id IS NULL) <> (owner_org_id IS NULL))
);
CREATE UNIQUE INDEX projects_user_slug ON projects(owner_user_id, slug) WHERE owner_user_id IS NOT NULL;
CREATE UNIQUE INDEX projects_org_slug ON projects(owner_org_id, slug) WHERE owner_org_id IS NOT NULL;
CREATE TABLE project_files (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  content TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (project_id, path)
);
CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT,
  org_id TEXT,
  project_id TEXT,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  meta_json TEXT NOT NULL DEFAULT '{}',
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX activity_actor ON activity(actor_id, id);
CREATE INDEX activity_org ON activity(org_id, id);
CREATE INDEX activity_project ON activity(project_id, id);
CREATE TABLE outbox (
  id TEXT PRIMARY KEY,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  error TEXT
);
CREATE TABLE packages (
  name TEXT PRIMARY KEY,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
  owner_org_id TEXT REFERENCES orgs(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE package_maintainers (
  package_name TEXT NOT NULL REFERENCES packages(name) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'maintainer' CHECK (role IN ('owner','maintainer')),
  PRIMARY KEY (package_name, user_id)
);
CREATE TABLE package_versions (
  package_name TEXT NOT NULL REFERENCES packages(name) ON DELETE CASCADE,
  version TEXT NOT NULL,
  integrity TEXT NOT NULL,
  size INTEGER NOT NULL,
  manifest_json TEXT NOT NULL,
  readme TEXT NOT NULL DEFAULT '',
  archive BLOB NOT NULL,
  published_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  published_at TEXT NOT NULL,
  deprecated TEXT,
  yanked_at TEXT,
  PRIMARY KEY (package_name, version)
);
CREATE TABLE package_downloads (
  package_name TEXT NOT NULL,
  version TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (package_name, version, day)
);
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('package','review','project','user')),
  target TEXT NOT NULL,
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  resolution TEXT,
  resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX reports_status ON reports(status, created_at);
`,
  },
  {
    version: 2, name: "ai_assistant_usage", sql: `
CREATE TABLE ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  feature TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cost_usd REAL,
  ok INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX ai_usage_user_day ON ai_usage(user_id, created_at);
`,
  },
  {
    version: 3, name: "admin_flags_usage", sql: `
CREATE TABLE feature_flags (
  key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE usage_daily (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, user_id)
);
ALTER TABLE users ADD COLUMN last_seen_at TEXT;
ALTER TABLE users ADD COLUMN suspended_reason TEXT;
CREATE INDEX activity_action ON activity(action, id);
`,
  },
  {
    version: 4, name: "marketplace", sql: `
ALTER TABLE packages ADD COLUMN category TEXT NOT NULL DEFAULT 'library';
ALTER TABLE packages ADD COLUMN keywords TEXT NOT NULL DEFAULT '';
ALTER TABLE packages ADD COLUMN license TEXT NOT NULL DEFAULT '';
ALTER TABLE packages ADD COLUMN repository TEXT NOT NULL DEFAULT '';
ALTER TABLE packages ADD COLUMN homepage TEXT NOT NULL DEFAULT '';
ALTER TABLE packages ADD COLUMN featured_at TEXT;
CREATE TABLE reviews (
  id TEXT PRIMARY KEY,
  package_name TEXT NOT NULL REFERENCES packages(name) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  version TEXT,
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden')),
  hidden_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (package_name, user_id)
);
CREATE INDEX reviews_package ON reviews(package_name, status);
CREATE INDEX package_downloads_day ON package_downloads(day);
`,
  },
  {
    version: 5, name: "billing", sql: `
CREATE TABLE products (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('marketplace','plan')),
  package_name TEXT REFERENCES packages(name) ON DELETE CASCADE,
  plan TEXT,
  seller_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  seller_org_id TEXT REFERENCES orgs(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  currency TEXT NOT NULL DEFAULT 'usd',
  interval TEXT CHECK (interval IN ('month','year')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX products_active_package ON products(package_name) WHERE active = 1 AND package_name IS NOT NULL;
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  buyer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','refunded','partially_refunded','failed','expired','disputed')),
  provider TEXT NOT NULL,
  provider_session TEXT,
  provider_payment TEXT,
  provider_subscription TEXT,
  platform_fee_cents INTEGER NOT NULL DEFAULT 0,
  creator_share_cents INTEGER NOT NULL DEFAULT 0,
  refunded_cents INTEGER NOT NULL DEFAULT 0,
  receipt_number TEXT UNIQUE,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX orders_buyer ON orders(buyer_id, created_at);
CREATE TABLE subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  status TEXT NOT NULL CHECK (status IN ('active','past_due','canceled','incomplete')),
  provider_ref TEXT NOT NULL UNIQUE,
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE entitlements (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  source TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  granted_at TEXT NOT NULL,
  revoked_at TEXT,
  PRIMARY KEY (user_id, product_id)
);
CREATE TABLE ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_user_id TEXT,
  seller_org_id TEXT,
  order_id TEXT REFERENCES orders(id),
  kind TEXT NOT NULL CHECK (kind IN ('sale','refund','dispute','payout')),
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  available_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX ledger_seller ON ledger(seller_user_id, seller_org_id);
CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  subscription_id TEXT,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,
  hosted_url TEXT,
  period_start TEXT,
  period_end TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE billing_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  type TEXT NOT NULL,
  result TEXT NOT NULL,
  received_at TEXT NOT NULL
);
CREATE TABLE refund_requests (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','denied')),
  decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  decision_note TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
ALTER TABLE users ADD COLUMN billing_customer TEXT;
`,
  },
  {
    version: 6, name: "mail_delivery", sql: `
ALTER TABLE outbox ADD COLUMN kind TEXT NOT NULL DEFAULT 'general';
ALTER TABLE outbox ADD COLUMN category TEXT NOT NULL DEFAULT 'transactional' CHECK (category IN ('transactional','marketing'));
ALTER TABLE outbox ADD COLUMN status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','suppressed'));
ALTER TABLE outbox ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outbox ADD COLUMN next_attempt_at TEXT;
ALTER TABLE outbox ADD COLUMN provider_id TEXT;
ALTER TABLE outbox ADD COLUMN user_id TEXT;
UPDATE outbox SET status = 'sent' WHERE sent_at IS NOT NULL;
CREATE INDEX outbox_due ON outbox(status, next_attempt_at);
CREATE TABLE mail_suppressions (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE server_kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`,
  },
  {
    version: 7, name: "playground_shares", sql: `
CREATE TABLE playground_shares (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  code TEXT NOT NULL,
  forked_from TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX playground_shares_user ON playground_shares(user_id, created_at);
`,
  },
  {
    version: 8, name: "cloud", sql: `
CREATE TABLE apps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  owner_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  owner_org_id TEXT REFERENCES orgs(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  env_json TEXT NOT NULL DEFAULT '{}',
  memory_mb INTEGER NOT NULL DEFAULT 128,
  allow_net INTEGER NOT NULL DEFAULT 0,
  ai_model TEXT,
  health_path TEXT NOT NULL DEFAULT '/',
  desired_state TEXT NOT NULL DEFAULT 'running' CHECK (desired_state IN ('running','stopped')),
  live_deployment_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((owner_user_id IS NULL) <> (owner_org_id IS NULL))
);
CREATE TABLE deployments (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('building','starting','live','failed','superseded','stopped')),
  source TEXT NOT NULL,
  files_json TEXT NOT NULL,
  entry TEXT NOT NULL,
  log TEXT NOT NULL DEFAULT '',
  error TEXT,
  rollback_of INTEGER,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  finished_at TEXT,
  UNIQUE (app_id, version)
);
CREATE TABLE app_secrets (
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (app_id, name)
);
CREATE TABLE app_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  version INTEGER,
  stream TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX app_logs_app ON app_logs(app_id, id);
CREATE TABLE app_metrics (
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  minute TEXT NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  total_ms REAL NOT NULL DEFAULT 0,
  max_ms REAL NOT NULL DEFAULT 0,
  rss_mb INTEGER,
  PRIMARY KEY (app_id, minute)
);
CREATE TABLE app_domains (
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  hostname TEXT NOT NULL UNIQUE COLLATE NOCASE,
  verify_token TEXT NOT NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (app_id, hostname)
);
CREATE TABLE app_kv (
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (app_id, key)
);
CREATE TABLE workflows (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  definition_json TEXT NOT NULL,
  schedule TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  notify_on_failure INTEGER NOT NULL DEFAULT 1,
  next_run_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (app_id, name)
);
CREATE TABLE workflow_runs (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed')),
  input TEXT NOT NULL,
  output TEXT,
  steps_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX workflow_runs_wf ON workflow_runs(workflow_id, started_at);
`,
  },
  {
    version: 9, name: "growth_analytics", sql: `
ALTER TABLE users ADD COLUMN referred_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN signup_source TEXT;
CREATE TABLE page_views (
  day TEXT NOT NULL,
  path TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path, source)
);
`,
  },
  {
    version: 10, name: "learning_progress", sql: `
CREATE TABLE learn_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, lesson_id)
);
`,
  },
];

export class Db {
  readonly raw: DatabaseSync;
  private cache = new Map<string, StatementSync>();

  constructor(path: string) {
    this.raw = new DatabaseSync(path);
    this.raw.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    if (path !== ":memory:") this.raw.exec("PRAGMA journal_mode = WAL;");
    this.migrate();
  }

  private stmt(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) { s = this.raw.prepare(sql); this.cache.set(sql, s); }
    return s;
  }
  get<T = Row>(sql: string, ...params: unknown[]): T | undefined { return this.stmt(sql).get(...(params as never[])) as T | undefined; }
  all<T = Row>(sql: string, ...params: unknown[]): T[] { return this.stmt(sql).all(...(params as never[])) as T[]; }
  run(sql: string, ...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint } { return this.stmt(sql).run(...(params as never[])); }
  tx<T>(fn: () => T): T {
    this.raw.exec("BEGIN IMMEDIATE");
    try { const r = fn(); this.raw.exec("COMMIT"); return r; } catch (e) { this.raw.exec("ROLLBACK"); throw e; }
  }

  version(): number {
    return Number(this.get<{ v: number }>("SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations")?.v ?? 0);
  }

  private migrate() {
    this.raw.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)");
    const current = this.version();
    for (const m of MIGRATIONS) {
      if (m.version <= current) continue;
      this.tx(() => {
        this.raw.exec(m.sql);
        this.run("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)", m.version, m.name, new Date().toISOString());
      });
    }
  }

  /** Consistent online backup (VACUUM INTO) — see docs/DEPLOYMENT.md. */
  backup(toPath: string) { this.raw.exec(`VACUUM INTO '${toPath.replace(/'/g, "''")}'`); }
  close() { this.raw.close(); }
}

export const now = () => new Date().toISOString();
