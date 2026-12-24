// Product notifications: welcome mail, Cloud deployment/instance alerts. All are service mail about
// the user's own account or apps (category "transactional"); deployment alerts honour the user's
// "deploys" notification preference. Billing mail lives with the billing events in billing.ts.
import type { App } from "./app.js";

export function welcomeBody(publicUrl: string, username: string) {
  return `Hi ${username},

Welcome to OUMUA, and thanks for confirming your email address. Here's how to get going:

1. Write and run your first program
   In the browser: ${publicUrl}/studio/
   Or download OUMUA Studio for your computer: ${publicUrl}/downloads/

2. Learn the language step by step
   Learning Center: ${publicUrl}/learn/
   Documentation: ${publicUrl}/docs/

3. Try the built-in AI
   ai task / ai agent / tool function are part of the language: ${publicUrl}/docs/#/ai/overview

4. Deploy something
   OUMUA Cloud runs any program that defines handle(req): ${publicUrl}/docs/#/platform/cloud

Questions or ideas? Reply to this email or visit ${publicUrl}/community/.

— The OUMUA team`;
}

/** Recipients for an app's alerts: the owner, or an org's owners/admins, who haven't turned deploy mail off. */
function appRecipients(app: App, appId: string): { id: string; email: string }[] {
  const rows = app.db.all<{ id: string; email: string; notify_json: string }>(
    `SELECT u.id, u.email, u.notify_json FROM apps a JOIN users u ON u.id = a.owner_user_id WHERE a.id = ?
     UNION SELECT u.id, u.email, u.notify_json FROM apps a JOIN memberships m ON m.org_id = a.owner_org_id AND m.role IN ('owner','admin') JOIN users u ON u.id = m.user_id WHERE a.id = ?`, appId, appId);
  return rows.filter((r) => { try { return JSON.parse(r.notify_json).deploys !== false; } catch { return true; } });
}

export function notifyApp(app: App, appId: string, subject: string, body: string) {
  const name = app.db.get<{ name: string }>("SELECT name FROM apps WHERE id = ?", appId)?.name ?? "your app";
  for (const r of appRecipients(app, appId)) app.sendMail(r.email, subject.replaceAll("{app}", name), `${body.replaceAll("{app}", name)}\n\nOpen the dashboard: ${app.config.publicUrl}/cloud/#/app/${encodeURIComponent(name)}\nYou can turn deployment emails off in Account → Notifications.`, { kind: "deploy", userId: r.id });
}
