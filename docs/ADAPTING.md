# Adapting this agent when the official guide changes

The evidence guide and starter are published (Docs v1.0, 2026-11-19, changelog to 23 Nov 2026, repo `gensyn-ai/gensyn-delphi-skills`). API key access opened 23 Nov 2026; the competition and the first markets open 26 Nov 2026, 00:00 WIB (25 Nov 17:00 UTC). This repo was written against `@gensyn-ai/gensyn-delphi-sdk` **2.4.1** (EvidenceClient landed in 2.2.0, terms in 2.3.0). If the published guide disagrees with the code, change the Delphi layer first and leave the dashboard alone.

The only file that imports the SDK is `src/delphi/client.ts`. The beliefs that file encodes are listed in `src/delphi/assumptions.ts`.

## 1. Base URL

`DELPHI_API_URL` in `.env`. The default is `https://delphi.fyi/v1` because the published guide uses it. The key page in the brief (`https://api-access.delphi.fyi/`) issues mainnet keys that also work on `https://api.delphi.fyi/v1` — use that host as the fallback if the documented host ever refuses the key.

The official starter instead requires you to pass `DELPHI_API_URL` yourself (`https://<Delphi app domain>/v1`). If the guide names a different host, change the value in `.env` only. The client sends that string as `EvidenceClient`'s `baseUrl`.

## 2. Market list

`src/watcher/markets.ts`

- `fetchMarkets` requests `{COMPETITION_SITE_URL}/markets.json`.
- `parseMarketFeed` accepts either an array or `{ markets: [...] }`, which is what `examples/evidence-starter` reads.
- `normalizeMarket` maps these aliases:
  - address: `address`, `marketAddress`, `id`
  - question: `question`, `title`, `name`
  - odds: `odds.yes`, `yesPrice`, `impliedProbability`, `probability` (a number above 1 is treated as a percent)
  - forecaster: `forecaster.yes`, `forecasterYes`, `aiProbability`, `forecast` — used only when market odds are missing
  - cutoff: `evidenceCutoffAt`, `evidence_cutoff`, `cutoff`, `evidenceCutoff`
  - close: `closesAt`, `closeTime`, `resolvesAt`, `tradingDeadline`
  - pot: `rewardPotUsd`, `rewardPot`, `pot`, `judgementPot`
  - sources: `dataSources`, `sources`, `links`
  - resolution criteria: `resolutionCriteria`, `criteria`, `proof_text`, `proofText`, `resolution` — the market's own text of what figure, from whom, decides it. The researcher reads the threshold and the authority out of it (see §9).

If a field is renamed, add the new name in `normalizeMarket`. Do not scatter the rename through the picker.

## 3. Submit, terms, idempotency

`src/delphi/client.ts`, class `SdkGateway`.

Current calls:

- `getTerms()` then `acceptTerms(version)` only when `ACCEPT_TERMS` equals `terms.version`
- `getLimits()` in the preflight: the batch stops when `submitsLeftThisHour` or `dailyCapLeft` is 0
- `getEntryState(market)` and `listSubmissions({ market })` before a send
- `submitEvidence({ note, links, files, marketAddress, idempotencyKey })`
- `waitForSubmission(id)` after a send, and `retrySubmission(id)` when a submission failed and the API says it can be retried

Before research starts, the pipeline checks the same three things in order: the terms (live mode only — a dry-run gateway answers without calling Delphi), the limits for the batch, and `getEntryState(market)` for each picked market (`gateway.entryState` in `src/delphi/client.ts`, wired in `src/pipeline.ts`). A market that cannot take a submission is never researched. A read failure on the entry state does not block research — nothing is sent without the submit preflight, which checks the state again.

`src/submit/submit.ts` writes the idempotency key into `data/ledger.json` **before** `gateway.submit`. If the method is renamed, change `SdkGateway.submit` only, and keep passing the stored key.

There is no side field in SDK 2.4.1. `src/note.ts` `buildNote` writes `Side: YES` or `Side: NO` into the note. If the API adds a side argument, add it in `SdkGateway.submit` and stop relying on the sentence in the note.

`termsAccepted` on `submitEvidence` is deprecated and ignored. Do not send it.

## 4. Headers and the key

The SDK sets `Authorization: Bearer`, `X-Agent-Id`, `X-Agent-Harness`, and `X-Agent-Model` from:

- `DELPHI_API_ACCESS_KEY` (fallback `DELPHI_API_KEY`)
- `AGENT_ID`, `AGENT_HARNESS`, `AGENT_MODEL`

The guide also wants a `User-Agent` on every call. The SDK does not send one by itself, so `createGateway` passes it as an `extraHeaders` entry (`User-Agent: evidence-miner/1.0`, defined in `src/http.ts`). Direct calls — the researcher, the market-list fetch, and the feedback POST — send the same header themselves.

Nothing in the repo should print those values. `src/redact.ts` strips them from errors. Keep new logs on the `Logger` from `createLogger`.

## 5. Caps, files, and the PDF

- 3 submissions per market and the 10 / 3 qualification totals live in `src/delphi/assumptions.ts` and are applied by `src/picker/pick.ts` and `src/gates/quality.ts`.
- One submission holds at most 3 items in total: the note (1) + each link (1) + each file (1). Changed 23 Nov 2026, down from 8. A 4th item is refused with `400 invalid_request`. Enforced in `evaluateGates` (`items` check).
- Allowed extensions: pdf, png, jpg, jpeg, webp, doc, docx, csv, txt. Enforced in `evaluateGates`. The note is capped at 8,000 characters and all files together at 10 MB.
- `ATTACH_EVIDENCE_PDF` (default `true`) is read in `src/config.ts`. `src/pdf/evidence-pdf.ts` `syncEvidencePdf` writes one page and skips it when the note and links already use the 3-item limit.
- The 3-slot indicator is `marketSlots` in `src/picker/pick.ts`. The dashboard reads `slots` / `slotsRemaining` from `src/state.ts`. It is the submission cap, not the file cap. File slots are separate and labeled "Files".

## 6. Feedback

SDK 2.4.1 has no feedback method, so the program POSTs to the official endpoint itself: `POST https://feedback.delphi.fyi/v1/feedback` with the `x-api-key` header (the API key is a header, never part of the body) and a body of `{ wallet, area, text, title?, marketId?, submissionId?, topic? }`. `area` is one of `api, keys, markets, judging, rewards, docs, site, other`; `text` is 1–4,000 characters. `pnpm feedback` writes `data/feedback-draft.md`. `pnpm feedback --send` POSTs it only when `DELPHI_FEEDBACK_URL`, the API key, and `DELPHI_WALLET` are all set — the wallet in the body must be the wallet the key was created with, or the endpoint answers `403 wallet_mismatch`. If Delphi adds a client method, call it from `SdkGateway.feedback` and leave `src/feedback/feedback.ts` as the file writer.

## 7. Sample data

`src/watcher/fixtures.ts` is fiction for the dry-run with no key and no site URL. `seedSample` copies it into `data/`. Sample drafts are refused in `submitApproved` even if `--live` is passed. Do not point sample addresses at real markets.

With `COMPETITION_SITE_URL` set, a dry-run reads and researches the live market list even without an API key — research only fetches public pages, and the dry gateway refuses to send anything. Sample data is used only when `--sample` is passed or no site URL is set.

## 9. Research quality

`src/researcher/research.ts` reads, in order:

1. The market's own `dataSources` — its resolution sources (e.g. `bk.admin.ch`, `destatis.de`, `bls.gov`). These carry the draft.
2. GDELT, then Google News RSS.
3. Wikipedia, last, and only as a supporting link. A draft is never built from Wikipedia alone.

`src/researcher/signals.ts` holds the pure rules, shared with the quality gate:

- **Relevance.** A quote must name the market's entity (from the question and the resolution criteria) and carry a figure, a date, or an outcome word. Disambiguation hatnotes ("Not to be confused with ...") are never quotes. The entity list keeps only distinctive words: numbers, years, and paperwork words ("report", "release", "Resolution criteria", "Corrected Nov") are not entities, so a figure about something else (vacancies on a CPI market) never passes. The naming has to add up: a phrase or an acronym ("CPI", "BLS") counts double, a common word counts single — one "Swiss" plus a stray percent is a sentence about something Swiss, not about this market. A single word matches as a whole word, or as the start of a longer word when it is at least four letters ("rain" in "rainfall", "price" in "prices"); short words never match inside another word ("act" in "manufacturer").
- **Side.** Threshold markets are decided by comparing the figure in the quote with the threshold read from the criteria ("≥50.0%", "2.8% or higher", "≥60 seats", "+90,000 or more", "under 2:03:00"). A spelled-out "1.6 percent" counts as a percent. Event markets are decided by outcome words (approved / rejected, passed / failed). When neither gives a side, no draft is made — never a "Side not ready" draft.
- **Period.** On a threshold market the figure must be the month the market asks for: October CPI never decides a November CPI market, and October NFP never decides a November NFP market. The month is read from the quote itself ("in October"), not from when the page was written ("On November 6, 2026 the Bureau published the October Employment Situation" is October data). A quote that names no month cannot be checked and is allowed; a deadline market ("released by Dec 2026") has no threshold, so a November release is never rejected as the wrong period.
- **Quote.** `extractQuote` skips page chrome ("Skip to content", "Sign in now", language pickers) and takes the most informative sentence, not the first one: a sentence that names the market, carries a date, and decides the side beats navigation text that mentions the subject.
- **Note.** `src/note.ts` starts every note with `As of YYYY-MM-DD:`, then the dated fact, then `Side: YES — <one-sentence reason>.`, then `Source:` with the original URL. The date is the date inside the quote itself ("29 October 2026" counts, European order included), not a stray date from elsewhere on the page.

Research goes past the top four picks: the top markets are often events that have not happened yet (a vote on Nov 29, a jobs report on Dec 4), so their pages carry no decidable fact. `researchMarkets` tries up to eight markets a run and stops once two drafts exist.

`src/gates/quality.ts` re-checks relevance on every draft, and the existing `side` and `cap` checks still hold: one side per market, at most 3 submissions per market, duplicates refused by the preflight's `listSubmissions` check. The gate also re-checks the period: a draft whose quote is last month's figure fails the "Right period" check even if it names the right subject.

## 10. Check after a change

```bash
pnpm install
pnpm test
pnpm exec tsc --noEmit
pnpm start --dry-run
```

Dry-run must still open http://127.0.0.1:3737 with no API key. Live sending still requires `DELPHI_API_ACCESS_KEY`, `--live`, and accepted terms.
