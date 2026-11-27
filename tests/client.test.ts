import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../src/config.js";
import { createGateway } from "../src/delphi/client.js";

function makeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    root: "/tmp/test",
    dataDir: "/tmp/test/data",
    apiKey: "test-key-123",
    apiUrl: "https://delphi.fyi/v1",
    siteUrl: "https://competition.delphi.fyi",
    agentId: "test-agent",
    agentHarness: "test-harness",
    agentModel: "",
    owner: "",
    acceptTerms: "",
    feedbackUrl: "https://feedback.delphi.fyi/v1/feedback",
    wallet: "0xwallet",
    llmApiKey: "",
    llmBaseUrl: "",
    llmModel: "",
    live: true,
    preferSample: false,
    attachPdf: true,
    port: 3737,
    host: "127.0.0.1",
    openBrowser: false,
    help: false,
    feedback: false,
    feedbackSend: false,
    feedbackText: "",
    resetSample: false,
    secrets: ["test-key-123"],
    ...overrides,
  };
}

interface Route {
  match: (url: string, method: string) => boolean;
  status?: number;
  body: unknown;
}

interface Call {
  url: string;
  init: RequestInit;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function stubFetch(routes: Route[], calls: Call[] = []): void {
  vi.stubGlobal(
    "fetch",
    async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      const method = (init.method || "GET").toUpperCase();
      const route = routes.find((r) => r.match(url, method));
      if (!route) return jsonResponse({ error: { code: "not_found", message: "no stub route" } }, 404);
      return jsonResponse(route.body, route.status ?? 200);
    },
  );
}

function evidenceRoutes(limitsBody: unknown, limitsStatus = 200): Route[] {
  return [
    {
      match: (u, m) => m === "GET" && u.includes("/terms"),
      body: { version: "v1", url: "https://example.invalid/terms", acceptedAt: "2026-11-24T00:00:00.000Z" },
    },
    { match: (u, m) => m === "GET" && u.includes("/limits"), body: limitsBody, status: limitsStatus },
    {
      match: (u, m) => m === "GET" && u.includes("/entry-state"),
      body: { canSubmit: true, remainingOnMarket: 3 },
    },
    { match: (u, m) => m === "GET" && u.includes("/submissions"), body: { items: [] } },
  ];
}

const roomyLimits = {
  submitsLeftThisHour: 5,
  hourEndsAt: "2026-11-24T08:00:00.000Z",
  dailyCapLeft: 10,
  dailyCapResetAt: "2026-11-25T00:00:00.000Z",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("client limits and retry", () => {
  it("preflight passes when the limits have room", async () => {
    stubFetch(evidenceRoutes(roomyLimits));
    const gateway = await createGateway(makeConfig());
    const result = await gateway.preflight({
      marketAddress: "0xmarket",
      note: "Rain fell in Fictional City.",
      links: ["https://news-example.invalid/rain"],
    });
    expect(result.ok).toBe(true);
  });

  it("preflight stops when the hourly limit is used up", async () => {
    stubFetch(evidenceRoutes({ ...roomyLimits, submitsLeftThisHour: 0 }));
    const gateway = await createGateway(makeConfig());
    const result = await gateway.preflight({
      marketAddress: "0xmarket",
      note: "Rain fell in Fictional City.",
      links: ["https://news-example.invalid/rain"],
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/hourly/);
  });

  it("preflight stops when the daily cap is used up", async () => {
    stubFetch(evidenceRoutes({ ...roomyLimits, dailyCapLeft: 0 }));
    const gateway = await createGateway(makeConfig());
    const result = await gateway.preflight({
      marketAddress: "0xmarket",
      note: "Rain fell in Fictional City.",
      links: ["https://news-example.invalid/rain"],
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/daily/);
  });

  it("preflight proceeds when the limits call itself fails", async () => {
    stubFetch(evidenceRoutes({ error: { code: "server_error", message: "boom" } }, 500));
    const gateway = await createGateway(makeConfig());
    const result = await gateway.preflight({
      marketAddress: "0xmarket",
      note: "Rain fell in Fictional City.",
      links: ["https://news-example.invalid/rain"],
    });
    expect(result.ok).toBe(true);
  });

  it("preflight refuses a note Delphi already has on the market", async () => {
    const routes = evidenceRoutes(roomyLimits);
    routes[3] = {
      match: (u, m) => m === "GET" && u.includes("/submissions"),
      body: { items: [{ note: "Rain fell in Fictional City.", links: [] }] },
    };
    stubFetch(routes);
    const gateway = await createGateway(makeConfig());
    const result = await gateway.preflight({
      marketAddress: "0xmarket",
      note: "Rain fell in Fictional City.",
      links: ["https://news-example.invalid/rain"],
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/already has/);
  });

  it("entryState reports a market that cannot take a submission", async () => {
    stubFetch([
      {
        match: (u, m) => m === "GET" && u.includes("/entry-state"),
        body: { canSubmit: false, remainingOnMarket: 0 },
      },
    ]);
    const gateway = await createGateway(makeConfig());
    const state = await gateway.entryState("0xmarket");
    expect(state.ok).toBe(false);
    expect(state.canSubmit).toBe(false);
    expect(state.remainingOnMarket).toBe(0);
  });

  it("sends the agent headers and a User-Agent on every call", async () => {
    const calls: Call[] = [];
    stubFetch(evidenceRoutes(roomyLimits), calls);
    const gateway = await createGateway(makeConfig());
    await gateway.preflight({
      marketAddress: "0xmarket",
      note: "Rain fell in Fictional City.",
      links: ["https://news-example.invalid/rain"],
    });
    expect(calls.length).toBeGreaterThan(0);
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe("evidence-miner/1.0");
    expect(headers["X-Agent-Id"]).toBe("test-agent");
    expect(headers["X-Agent-Harness"]).toBe("test-harness");
    expect(headers["Authorization"]).toBe("Bearer test-key-123");
  });

  it("retry returns the receipt for a failed submission", async () => {
    stubFetch([
      {
        match: (u, m) => m === "POST" && u.includes("/submissions/abc/retry"),
        body: { id: "abc", status: "failed", canRetry: false },
      },
    ]);
    const gateway = await createGateway(makeConfig());
    const receipt = await gateway.retry("abc");
    expect(receipt?.remoteId).toBe("abc");
    expect(receipt?.status).toBe("failed");
  });

  it("retry returns null when the endpoint refuses", async () => {
    stubFetch([
      {
        match: (u, m) => m === "POST" && u.includes("/submissions/abc/retry"),
        body: { error: { code: "server_error", message: "boom" } },
        status: 500,
      },
    ]);
    const gateway = await createGateway(makeConfig());
    expect(await gateway.retry("abc")).toBeNull();
  });
});

describe("client feedback", () => {
  it("posts the official shape with the key as a header, never in the body", async () => {
    const calls: Call[] = [];
    stubFetch(
      [
        {
          match: (u, m) => m === "POST" && u.includes("feedback.delphi.fyi"),
          body: { id: "fb-1", createdAt: "2026-11-24T07:00:00.000Z" },
          status: 201,
        },
      ],
      calls,
    );
    const gateway = await createGateway(makeConfig());
    const result = await gateway.feedback({ text: "Something broke.", area: "other", title: "Evidence mining feedback" });
    expect(result.sent).toBe(true);
    expect(calls).toHaveLength(1);
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("test-key-123");
    expect(headers.authorization).toBeUndefined();
    const body = JSON.parse(String(calls[0].init.body)) as Record<string, string>;
    expect(body.wallet).toBe("0xwallet");
    expect(body.area).toBe("other");
    expect(body.text).toBe("Something broke.");
    expect(body.title).toBe("Evidence mining feedback");
    expect(body.topic).toBe("agent-competition-evidence-mining");
    expect(String(calls[0].init.body)).not.toContain("test-key-123");
  });

  it("refuses to send without a wallet", async () => {
    const calls: Call[] = [];
    stubFetch([], calls);
    const gateway = await createGateway(makeConfig({ wallet: "" }));
    const result = await gateway.feedback({ text: "Something broke." });
    expect(result.sent).toBe(false);
    expect(result.detail).toMatch(/DELPHI_WALLET/);
    expect(calls).toHaveLength(0);
  });

  it("reports a wallet mismatch", async () => {
    stubFetch([
      {
        match: (u, m) => m === "POST" && u.includes("feedback.delphi.fyi"),
        body: { error: { code: "wallet_mismatch", message: "wallet does not match the key" } },
        status: 403,
      },
    ]);
    const gateway = await createGateway(makeConfig());
    const result = await gateway.feedback({ text: "Something broke." });
    expect(result.sent).toBe(false);
    expect(result.detail).toMatch(/wallet_mismatch/);
  });
});
