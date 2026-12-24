// A local stand-in for the parts of the Stripe REST API the billing adapter calls, used ONLY by
// automated tests. It proves the adapter's requests and our webhook handling; it does not prove
// that a real Stripe account is configured (see docs/TESTING.md).
import * as http from "node:http";
import * as crypto from "node:crypto";

export interface FakeStripe { base: string; secret: string; webhookSecret: string; calls: { method: string; path: string; params: URLSearchParams; auth: string; idem: string | undefined }[]; sign(payload: string, t?: number): string; close(): Promise<void> }

export async function startFakeStripe(): Promise<FakeStripe> {
  const calls: FakeStripe["calls"] = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      const params = new URLSearchParams(body);
      const path = (req.url ?? "").split("?")[0];
      calls.push({ method: req.method ?? "GET", path, params, auth: String(req.headers.authorization ?? ""), idem: req.headers["idempotency-key"] as string | undefined });
      const json = (code: number, o: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
      if (req.headers.authorization !== "Bearer sk_test_fake") return json(401, { error: { message: "Invalid API Key provided" } });
      if (path === "/v1/checkout/sessions") return json(200, { id: `cs_test_${++n}`, url: `https://checkout.example.test/pay/cs_test_${n}` });
      if (path === "/v1/refunds") return json(200, { id: `re_${++n}`, status: "succeeded" });
      if (path.startsWith("/v1/subscriptions/")) return json(200, { id: path.split("/").pop(), cancel_at_period_end: true });
      if (path === "/v1/billing_portal/sessions") return json(200, { url: "https://billing.example.test/session" });
      json(404, { error: { message: "unknown endpoint" } });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const webhookSecret = "whsec_test_fake";
  return {
    base: `http://127.0.0.1:${(server.address() as { port: number }).port}`, secret: "sk_test_fake", webhookSecret, calls,
    sign(payload: string, t = Math.floor(Date.now() / 1000)) { return `t=${t},v1=${crypto.createHmac("sha256", webhookSecret).update(`${t}.${payload}`).digest("hex")}`; },
    close: () => new Promise((r) => server.close(() => r())),
  };
}
