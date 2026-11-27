import type { DraftLink, Side } from "./types.js";

/**
 * ASSUMPTION: submitEvidence has no side field (SDK 2.4.1).
 * The side is written into the note. See docs/ADAPTING.md if the API adds one.
 *
 * The note starts with "As of YYYY-MM-DD:" and then carries the dated fact
 * itself, the side with its one-sentence reason, and the link to the
 * original source — so the judge can verify it without opening a browser.
 */
export function buildNote(input: {
  publishedAt: string | null;
  side: Side | null;
  quote: string;
  reason?: string;
  rationale?: string;
  links: Pick<DraftLink, "url">[];
  question?: string;
}): string {
  const date = input.publishedAt ? input.publishedAt.slice(0, 10) : "an unknown date";
  const side = input.side ?? "UNSET";
  const reason = (input.reason ?? input.rationale ?? "").trim();
  const first = `As of ${date}: ${input.quote.trim()}`;
  const second = reason
    ? `Side: ${side} — ${reason.endsWith(".") || reason.endsWith("!") || reason.endsWith("?") ? reason : `${reason}.`}`
    : `Side: ${side}.`;
  const urls = input.links.map((link) => link.url).filter(Boolean);
  return [first, second, "Source:", ...urls].join("\n");
}
