import type { DraftLink, Side } from "./types.js";

/**
 * ASSUMPTION: submitEvidence has no side field (SDK 2.4.0).
 * The side is written into the note. See docs/ADAPTING.md if the API adds one.
 *
 * The official guide wants the note to carry the facts, the sources, and why
 * the excerpt is relevant to how the market resolves — so the note ends with
 * a Relevance line that ties the quote to the question and the filed side.
 */
export function buildNote(input: {
  publishedAt: string | null;
  side: Side | null;
  quote: string;
  links: Pick<DraftLink, "url">[];
  question?: string;
}): string {
  const date = input.publishedAt ? input.publishedAt.slice(0, 10) : "an unknown date";
  const side = input.side ?? "UNSET";
  const urls = input.links.map((link) => link.url).filter(Boolean);
  const lines = [`As of ${date}. Side: ${side}.`, input.quote.trim()];
  if (input.question) {
    lines.push(`Relevance: filed on ${side}. The excerpt is evidence for how "${input.question}" resolves.`);
  }
  lines.push("Source:", ...urls);
  return lines.join("\n");
}
