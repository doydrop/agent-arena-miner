import { ASSUMPTIONS } from "../delphi/assumptions.js";
import { describePeriod, extractAnchors, extractNumbers, extractQuotePeriod, periodMatches, relevance } from "../researcher/signals.js";
import type { Draft, GateCheck, GateHistoryItem, GateReport } from "../types.js";

const ALLOWED = new Set<string>(ASSUMPTIONS.allowedFileExtensions);

export function hostKind(url: string): "x" | "reddit" | "web" {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    if (host === "x.com" || host.endsWith(".x.com") || host === "twitter.com" || host.endsWith(".twitter.com")) {
      return "x";
    }
    if (host === "reddit.com" || host.endsWith(".reddit.com")) return "reddit";
    return "web";
  } catch {
    return "web";
  }
}

export function needsScreenshot(draft: Pick<Draft, "requiresScreenshot" | "kind" | "links">): boolean {
  if (draft.requiresScreenshot) return true;
  if (draft.kind === "x" || draft.kind === "reddit" || draft.kind === "paywall") return true;
  return draft.links.some((link) => hostKind(link.url) !== "web");
}

export function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function sameMarket(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function isHttp(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const NAV_PHRASES = [
  "go to content",
  "go to navigation",
  "go to footer",
  "skip to content",
  "skip to main",
  "skip to navigation",
  "skip to footer",
  "skip to ",
  "click to expand",
  "click to collapse",
  "opens new window",
  "home help",
];

const LANGUAGE_SWITCH = /\b(fran[cç]ais|deutsch|espa[nñ]ol|english)\b/i;

const MONTH_NAMES = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MONTH_ABBR = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_WORD = [...MONTH_NAMES, "sept", ...MONTH_ABBR].join("|");

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
  raw: string;
}

function monthIndex(name: string): number {
  const lower = name.toLowerCase().replace(/\.$/, "");
  const full = MONTH_NAMES.indexOf(lower);
  if (full >= 0) return full;
  if (lower === "sept") return 8;
  return MONTH_ABBR.indexOf(lower);
}

/** Full calendar dates named in a question or quote, including abbreviations. */
export function extractCalendarDates(text: string): CalendarDate[] {
  const dates: CalendarDate[] = [];
  const seen = new Set<string>();
  const push = (year: number, month: number, day: number, raw: string) => {
    if (month < 0 || month > 11 || day < 1 || day > 31) return;
    const key = `${year}-${month}-${day}`;
    if (seen.has(key)) return;
    seen.add(key);
    dates.push({ year, month, day, raw: raw.trim() });
  };
  const monthDayYear = new RegExp(`\\b(${MONTH_WORD})\\.?\\s+(\\d{1,2}),?\\s+(20\\d{2})\\b`, "gi");
  let match: RegExpExecArray | null;
  while ((match = monthDayYear.exec(text)) !== null) {
    push(Number(match[3]), monthIndex(match[1]), Number(match[2]), match[0]);
  }
  const dayMonthYear = new RegExp(`\\b(\\d{1,2})\\s+(${MONTH_WORD})\\.?\\s+(20\\d{2})\\b`, "gi");
  while ((match = dayMonthYear.exec(text)) !== null) {
    push(Number(match[3]), monthIndex(match[2]), Number(match[1]), match[0]);
  }
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/g;
  while ((match = iso.exec(text)) !== null) {
    push(Number(match[1]), Number(match[2]) - 1, Number(match[3]), match[0]);
  }
  return dates;
}

export function formatCalendarDate(date: CalendarDate): string {
  const name = MONTH_NAMES[date.month];
  return `${name[0].toUpperCase()}${name.slice(1)} ${date.day}, ${date.year}`;
}

function sameCalendarDay(a: CalendarDate, b: CalendarDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

function isYearNumber(value: number): boolean {
  return Number.isInteger(value) && value >= 1900 && value <= 2099;
}

function dateSpans(text: string): { start: number; end: number }[] {
  return extractCalendarDates(text).map((date) => {
    const start = text.toLowerCase().indexOf(date.raw.toLowerCase());
    return { start, end: start >= 0 ? start + date.raw.length : -1 };
  }).filter((span) => span.start >= 0);
}

/** A figure or a calendar/period date, not a comma, a year, or a day inside a date. */
export function hasConcreteFact(quote: string, publishedAt: string | null): boolean {
  if (extractCalendarDates(quote).length > 0) return true;
  if (extractQuotePeriod(quote, publishedAt)) return true;
  const spans = dateSpans(quote);
  return extractNumbers(quote).some((hit) => {
    if (!/\d/.test(hit.raw)) return false;
    if (hit.unit === "" && isYearNumber(hit.value)) return false;
    if (spans.some((span) => hit.index >= span.start && hit.index < span.end)) return false;
    return true;
  });
}

/**
 * Page chrome, language switchers, or a list of headlines. None of that is
 * a fact about the market.
 */
export function boilerplateReason(quote: string): string | null {
  const lower = quote.toLowerCase();
  const nav = NAV_PHRASES.find((phrase) => lower.includes(phrase));
  if (nav) {
    return `The quote looks like site navigation ("${nav.trim()}"), not evidence. Find an excerpt that states a fact about this market.`;
  }
  if (LANGUAGE_SWITCH.test(quote) && /\b(home|help|menu|navigation|footer|content)\b/i.test(quote)) {
    return "The quote looks like a page menu or language switcher, not evidence. Find an excerpt that states a fact about this market.";
  }
  const headlines = (lower.match(/\bheadlines\b/g) ?? []).length;
  const bylines = (quote.match(/\bBy\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)+/g) ?? []).length;
  if (headlines >= 2 || bylines >= 2) {
    return "The quote is a list of headlines or bylines, not a dated fact about this market. Find an excerpt that states the result or figure.";
  }
  const fragments = quote
    .split(/\n+|(?<=\bHeadlines\b)/i)
    .map((part) => part.trim())
    .filter(Boolean);
  const shortTitles = fragments.filter(
    (part) => part.length > 0 && part.length <= 80 && !/[.!?]$/.test(part) && /^[A-Z]/.test(part),
  );
  if (shortTitles.length >= 3) {
    return "The quote is a list of short headlines, not a dated fact about this market. Find an excerpt that states the result or figure.";
  }
  return null;
}

function isWikipedia(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return host === "wikipedia.org" || host.endsWith(".wikipedia.org");
  } catch {
    return false;
  }
}

function wikipediaSourceReason(links: { url: string }[]): string | null {
  const httpLinks = links.filter((link) => {
    try {
      const parsed = new URL(link.url);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  });
  if (httpLinks.length === 0) return null;
  const primary = httpLinks[0];
  const onlyWiki = httpLinks.every((link) => isWikipedia(link.url));
  if (onlyWiki || isWikipedia(primary.url)) {
    return "Wikipedia cannot be the only or main source. Use a primary source (the official release or a first-hand report) and keep Wikipedia as a supporting link at most.";
  }
  return null;
}

function check(id: string, label: string, ok: boolean, detail: string): GateCheck {
  return { id, label, ok, detail };
}

export function evaluateGates(draft: Draft, history: GateHistoryItem[]): GateReport {
  const checks: GateCheck[] = [];
  const quote = draft.quote.trim();
  checks.push(
    check(
      "quote",
      "Quote included",
      quote.length >= 40,
      quote.length >= 40 ? "The excerpt is long enough to stand on its own." : "Paste a quote of at least 40 characters.",
    ),
  );

  const chrome = boilerplateReason(quote);
  checks.push(
    check(
      "boilerplate",
      "Not boilerplate",
      !chrome,
      chrome ?? "The excerpt is a statement, not a menu, navigation, or headline list.",
    ),
  );

  // The quote has to be about this market: it must name the market's entity
  // and carry a number, a date, or an outcome word. A disambiguation
  // hatnote ("Not to be confused with ...") never passes.
  const anchors = extractAnchors(draft.question);
  const rel = relevance(quote, anchors);
  checks.push(
    check(
      "relevance",
      "Relevant quote",
      rel.ok,
      rel.ok
        ? `Names ${rel.entities.slice(0, 3).join(", ")}${rel.hasNumber ? ", with a figure" : ""}${rel.hasDate ? ", dated" : ""}.`
        : rel.hatnote
          ? "That sentence is a disambiguation note about another page, not evidence about this market."
          : "The quote does not name the market's entity, number, or date. Find an excerpt that is actually about this market.",
    ),
  );

  // On a threshold market the figure must be the month the market asks
  // for. October CPI never decides a November CPI market, so a draft
  // built from last month's figure stays here even if it names the right
  // subject. The same check also rejects a date for a different event
  // (August 31 by-elections on a December 7 market) and a quote with no
  // concrete number or date at all.
  const quotedPeriod = extractQuotePeriod(quote, draft.publishedAt ?? null);
  const periodOk = periodMatches(quote, draft.publishedAt ?? null, anchors);
  const marketDates = extractCalendarDates(draft.question);
  const quoteDates = extractCalendarDates(quote);
  const eventOk =
    marketDates.length === 0 ||
    quoteDates.length === 0 ||
    quoteDates.some((quoted) => marketDates.some((market) => sameCalendarDay(quoted, market)));
  const factOk = hasConcreteFact(quote, draft.publishedAt ?? null);
  const datedOk = periodOk && eventOk && factOk;
  let periodDetail = "The excerpt has a dated fact about this market.";
  if (!periodOk) {
    periodDetail = `The excerpt reports ${quotedPeriod ? describePeriod(quotedPeriod) : "an earlier month"} figures, but this market asks about ${anchors.period ? describePeriod(anchors.period) : "another month"}. Find an excerpt for the right month.`;
  } else if (!eventOk) {
    periodDetail = `The excerpt is about ${quoteDates.map(formatCalendarDate).join(" and ")}, but this market asks about ${marketDates.map(formatCalendarDate).join(" and ")}. Find an excerpt for the right date.`;
  } else if (!factOk) {
    periodDetail = "The quote has no concrete number or date. Find an excerpt that states a figure or a dated fact about this market.";
  } else if (anchors.period) {
    periodDetail = "The excerpt is about the month this market asks for.";
  }
  checks.push(check("period", "Right period", datedOk, periodDetail));

  const dated = Date.parse(draft.publishedAt ?? "");
  checks.push(
    check(
      "date",
      "Dated source",
      Number.isFinite(dated),
      Number.isFinite(dated) ? `Dated ${draft.publishedAt?.slice(0, 10)}.` : "Add the date the source was published.",
    ),
  );

  const primary = draft.links[0]?.url ?? "";
  checks.push(
    check(
      "url",
      "Source URL",
      isHttp(primary),
      isHttp(primary) ? primary : "Add an http or https link to the source.",
    ),
  );

  const wiki = wikipediaSourceReason(draft.links);
  checks.push(
    check(
      "source",
      "Source quality",
      !wiki,
      wiki ?? "The main source is not Wikipedia.",
    ),
  );

  const shot = needsScreenshot(draft);
  const hasShot = draft.files.some((file) => file.role === "screenshot");
  if (shot && hasShot) {
    checks.push(
      check(
        "fetch",
        "Plain fetch",
        true,
        "X, Reddit, and paywalled pages usually fail a plain fetch. The screenshot and the pasted quote stand in for it.",
      ),
    );
  } else if (draft.plainFetch === "ok") {
    checks.push(check("fetch", "Plain fetch", true, "The URL opened with one plain fetch."));
  } else {
    checks.push(
      check(
        "fetch",
        "Plain fetch",
        false,
        "This URL did not open with a plain fetch. The judge will not open a browser either.",
      ),
    );
  }

  checks.push(
    check(
      "screenshot",
      "Screenshot",
      !shot || hasShot,
      !shot
        ? "This source does not need a screenshot."
        : hasShot
          ? "A screenshot is attached."
          : "Attach a screenshot that shows the URL and the date.",
    ),
  );

  const quoteKey = normalizeText(quote);
  const duplicate = history.some((item) => {
    if (!item.countsTowardCap) return false;
    const pastQuote = normalizeText(item.quote || item.note);
    const sameQuote = quoteKey.length >= 40 && (pastQuote === quoteKey || pastQuote.includes(quoteKey));
    const sameLink = draft.links.some((link) =>
      item.links.some((past) => past.replace(/\/+$/, "").toLowerCase() === link.url.replace(/\/+$/, "").toLowerCase()),
    );
    return sameQuote || sameLink;
  });
  checks.push(
    check(
      "dedupe",
      "New information",
      !duplicate,
      duplicate
        ? "This quote or link is already in a submission you sent."
        : "This is not a repeat of your past submissions.",
    ),
  );

  const past = history.filter((item) => item.countsTowardCap && sameMarket(item.marketAddress, draft.marketAddress));
  const sides = new Set(past.map((item) => item.side));
  let sideOk = draft.side === "YES" || draft.side === "NO";
  let sideDetail = sideOk ? `Filed on ${draft.side} only.` : "Pick YES or NO. One draft takes one side.";
  if (sideOk && sides.size > 1) {
    sideOk = false;
    sideDetail = "This market already has submissions on both sides. They cancel out, so this draft stays here.";
  } else if (sideOk && sides.size === 1 && !sides.has(draft.side!)) {
    sideOk = false;
    sideDetail = `You already submitted ${[...sides][0]} on this market. Stay on that side.`;
  }
  checks.push(check("side", "One side", sideOk, sideDetail));

  const underCap = past.length < ASSUMPTIONS.maxSubmissionsPerMarket;
  checks.push(
    check(
      "cap",
      "Market cap",
      underCap,
      underCap
        ? `${past.length} of ${ASSUMPTIONS.maxSubmissionsPerMarket} submissions used on this market.`
        : "This market already has 3 submissions. The cap is full.",
    ),
  );

  const tooMany = draft.files.length > ASSUMPTIONS.maxFilesPerSubmission;
  const badExt = draft.files.find((file) => !ALLOWED.has((file.name.split(".").pop() ?? "").toLowerCase()));
  checks.push(
    check(
      "files",
      "Files",
      !tooMany && !badExt,
      tooMany
        ? "A submission can carry at most 3 files. Remove one."
        : badExt
          ? `${badExt.name} is not a ${ASSUMPTIONS.allowedFileExtensions.join(", ")} file.`
          : `${draft.files.length} of ${ASSUMPTIONS.maxFilesPerSubmission} files attached.`,
    ),
  );

  // The guide counts the note (1) + each link (1) + each file (1) as items,
  // at most 3 in total. A 4th item is refused with 400 invalid_request.
  const items = 1 + draft.links.length + draft.files.length;
  checks.push(
    check(
      "items",
      "3-item limit",
      items <= ASSUMPTIONS.maxItemsPerSubmission,
      items <= ASSUMPTIONS.maxItemsPerSubmission
        ? `${items} of ${ASSUMPTIONS.maxItemsPerSubmission} items: the note, ${draft.links.length} link(s), ${draft.files.length} file(s).`
        : `That is ${items} items (the note, ${draft.links.length} link(s), ${draft.files.length} file(s)). Delphi refuses a 4th item. Remove a link or a file.`,
    ),
  );

  checks.push(
    check(
      "note-length",
      "Note length",
      draft.note.length <= ASSUMPTIONS.maxNoteChars,
      draft.note.length <= ASSUMPTIONS.maxNoteChars
        ? `The note is ${draft.note.length} of ${ASSUMPTIONS.maxNoteChars} characters.`
        : `The note is ${draft.note.length} characters. Delphi reads at most ${ASSUMPTIONS.maxNoteChars}. Shorten it.`,
    ),
  );

  const unknownSize = draft.files.some((file) => file.size == null);
  const totalBytes = draft.files.reduce((sum, file) => sum + (file.size ?? 0), 0);
  checks.push(
    check(
      "files-size",
      "File size",
      !unknownSize && totalBytes <= ASSUMPTIONS.maxTotalFileBytes,
      unknownSize
        ? "One file has no recorded size. Re-attach it so the 10 MB total can be checked."
        : totalBytes <= ASSUMPTIONS.maxTotalFileBytes
          ? `${(totalBytes / 1_048_576).toFixed(2)} MB of 10 MB of files attached.`
          : `${(totalBytes / 1_048_576).toFixed(2)} MB of files. Delphi accepts at most 10 MB in total. Remove a file.`,
    ),
  );

  const quoteInNote = quoteKey.length >= 40 && normalizeText(draft.note).includes(quoteKey.slice(0, 40));
  checks.push(
    check(
      "note",
      "Note carries the quote",
      quote.length < 40 || quoteInNote,
      quoteInNote || quote.length < 40
        ? "The note that would be sent includes the quote."
        : "The note must include the quote. Rebuild it from the fields.",
    ),
  );

  return { ok: checks.every((item) => item.ok), checks };
}

/** First failing reasons, for the CLI quality-gate step and the dashboard. */
export function qualityGateDetail(drafts: Draft[], history: GateHistoryItem[]): string {
  const held = drafts
    .filter((draft) => draft.status === "pending")
    .map((draft) => evaluateGates(draft, history).checks.find((item) => !item.ok)?.detail)
    .filter((detail): detail is string => Boolean(detail));
  if (held.length === 0) {
    return "A URL has to open once with no browser. X, Reddit, and paywalls need a quote and a screenshot.";
  }
  return `${held.length} draft${held.length === 1 ? "" : "s"} held at the gate. ${held.join(" ")}`;
}

export function historyFromSubmissions(
  submissions: {
    marketAddress: string;
    side: GateHistoryItem["side"];
    quote?: string;
    note: string;
    links: string[];
    countsTowardCap: boolean;
  }[],
): GateHistoryItem[] {
  return submissions.map((row) => ({
    marketAddress: row.marketAddress,
    side: row.side,
    quote: row.quote ?? "",
    note: row.note,
    links: row.links,
    countsTowardCap: row.countsTowardCap,
  }));
}
