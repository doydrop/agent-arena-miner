/**
 * Everything the rest of the program believes about Delphi.
 * The official guide is published (Docs v1.0, 2026-11-19, changelog to
 * 23 Nov 2026) in gensyn-ai/gensyn-delphi-skills. API key access opened
 * 23 Nov 2026; the competition and the first markets open 26 Nov 2026
 * 00:00 WIB (25 Nov 17:00 UTC). When the guide disagrees, change this file
 * and src/delphi/client.ts. The map is in docs/ADAPTING.md.
 *
 * Checked against @gensyn-ai/gensyn-delphi-sdk 2.4.0 (published 2026-11-19)
 * and examples/evidence-starter. EvidenceClient arrived in 2.2.0; terms in
 * 2.3.0; the fields below are the 2.4.0 surface. 2.2.0 itself is not on npm.
 */
export const ASSUMPTIONS = {
  sdk: "@gensyn-ai/gensyn-delphi-sdk",
  sdkVersion: "2.4.0",
  /**
   * Evidence API base from the published guide. The key page
   * (https://api-access.delphi.fyi/) issues mainnet keys that also work on
   * https://api.delphi.fyi/v1 — use that host as the fallback if the
   * documented host ever refuses the key. Override with DELPHI_API_URL.
   * The value includes /v1.
   */
  defaultApiUrl: "https://delphi.fyi/v1",
  /** Header names the brief and the SDK both send. */
  headers: {
    auth: "Authorization: Bearer",
    agentId: "X-Agent-Id",
    harness: "X-Agent-Harness",
    model: "X-Agent-Model",
    idempotency: "Idempotency-Key",
  },
  /**
   * submitEvidence({ note, links, files, marketAddress, idempotencyKey }).
   * Passing idempotencyKey is required for a safe retry. The SDK mints a new
   * UUID when the field is omitted.
   */
  submitMethod: "submitEvidence",
  /** No side argument exists. The note text carries "Side: YES" or "Side: NO". */
  sideInNote: true,
  /** getTerms() then acceptTerms(version). submitEvidence does not send termsAccepted. */
  termsMethods: ["getTerms", "acceptTerms"],
  /** Env name the starter reads before it will call acceptTerms. */
  acceptTermsEnv: "ACCEPT_TERMS",
  marketsPath: "/markets.json",
  /**
   * Starter shape: address, question, status, odds.yes, odds.no, evidenceCutoffAt, dataSources.
   * odds.yes may be 0..1 or a percent. Extra aliases are accepted in the watcher.
   * Forecaster probability is used only when market odds are missing.
   */
  oddsBand: [0.2, 0.8],
  maxSubmissionsPerMarket: 3,
  maxFilesPerSubmission: 3,
  /** One submission holds at most 3 items in total: the note (1) + each link (1) + each file (1). Changed 23 Nov 2026, down from 8. A 4th item is refused with 400 invalid_request. */
  maxItemsPerSubmission: 3,
  /** The note is capped at 8,000 characters by the guide. */
  maxNoteChars: 8000,
  /** All files in one submission together: at most 10 MB. A PDF may have at most 20 pages. */
  maxTotalFileBytes: 10_485_760,
  allowedFileExtensions: ["pdf", "png", "jpg", "jpeg", "webp", "doc", "docx", "csv", "txt"],
  qualifySubmissions: 10,
  qualifyMarkets: 3,
  /** Official feedback endpoint (feedback.delphi.fyi). Posted with x-api-key, not Bearer. */
  feedbackEndpoint: "https://feedback.delphi.fyi/v1/feedback",
  /** Sample mode pretends the clock is this instant so the fixture never expires. */
  sampleNow: "2026-11-24T02:15:00.000Z",
} as const;
