import type { Side } from "../types.js";

/**
 * Pure evidence signals: no network calls, so the quality gate can reuse
 * them on a draft and the tests can pin them down.
 *
 * The researcher's job is to find a dated fact the market has not priced.
 * These functions decide whether a quote is about the market at all
 * (relevance) and, when the quote carries a number or an outcome word, which
 * side it supports. A quote that names nothing from the market, or that is a
 * disambiguation hatnote, never becomes a draft. On a threshold market the
 * quote must also be about the month the market asks for: October data
 * never decides a November CPI or NFP market.
 */

export const STOPWORDS = new Set(
  "will the a an of to in on for and or be is are was were by from at as it this that with above below over under win lose before after during into than then per".split(
    " ",
  ),
);

/**
 * Words that name the paperwork around a fact, not the fact itself. They
 * never count as the market's entity: a sentence that only says "reported"
 * is not about the market. Month abbreviations, yes/no, and the criteria's
 * own boilerplate ("Resolution criteria", "Corrected Nov") are dates and
 * paperwork too, not entities. Full month names stay: "the October figure"
 * is a real subject.
 */
export const GENERIC = new Set(
  "report reports reported release releases released published publish change more least its first print percent result results resolution criteria corrected yes no win wins rate headline headlines may jan feb mar apr jun jul aug sep oct nov dec january february march april june july august september october november december".split(
    " ",
  ),
);

/** Sentences that describe a different page, not a fact about the market. */
export const HATNOTE = [
  "not to be confused with",
  "this article is about",
  "for other uses",
  "may refer to",
  "disambiguation",
  "redirects here",
  "this page is about",
];

export interface Threshold {
  op: ">=" | "<" | ">" | "<=";
  value: number;
  /** "%" | "seats" | "articles" | "s" (seconds) | "" (a plain count). */
  unit: string;
}

/** A calendar month the market asks about, e.g. November 2026. */
export interface Period {
  /** 0-based: 0 is January. */
  month: number;
  year: number;
}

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

function monthIndex(name: string): number {
  const lower = name.toLowerCase().replace(/\.$/, "");
  const full = MONTH_NAMES.indexOf(lower);
  if (full >= 0) return full;
  if (lower === "sept") return 8;
  return MONTH_ABBR.indexOf(lower);
}

/** Full month names first, so "september" wins over "sep" in a match. */
const MONTH_WORD = [...MONTH_NAMES, "sept", ...MONTH_ABBR].join("|");

/**
 * The reference period the market asks about: the first "Month YYYY" in
 * the question, else in the criteria. A release date ("Dec 2", "Nov 29,
 * 2026") is not a period — only a month directly followed by a year
 * counts, so "Nov 29, 2026" gives nothing here.
 */
export function extractTargetPeriod(question: string, criteria = ""): Period | null {
  const pattern = new RegExp(`\\b(${MONTH_WORD})\\.?(\\s+)(20\\d{2})\\b`, "gi");
  for (const text of [question, criteria]) {
    pattern.lastIndex = 0;
    const match = pattern.exec(text);
    if (!match) continue;
    const month = monthIndex(match[1]);
    if (month < 0) continue;
    return { month, year: Number(match[3]) };
  }
  return null;
}

/**
 * The month a quote's figure belongs to: the first month name that is not
 * part of a full date ("November 6, 2026" is when the page was written,
 * not what the figure measures). A bare month ("in October") takes its
 * year from the publication date; "November 2026" carries its own.
 * Nothing found means the quote names no period, so nothing can be
 * checked against it.
 */
export function extractQuotePeriod(quote: string, publishedAt: string | null): Period | null {
  const fullDate = new RegExp(
    `\\b(?:${MONTH_WORD})\\.?\\s+\\d{1,2},?\\s+20\\d{2}\\b|\\b\\d{1,2}\\s+(?:${MONTH_WORD})\\.?\\s+20\\d{2}\\b`,
    "gi",
  );
  const spans: { start: number; end: number }[] = [];
  let span: RegExpExecArray | null;
  while ((span = fullDate.exec(quote)) !== null) {
    spans.push({ start: span.index, end: span.index + span[0].length });
  }
  const mention = new RegExp(`\\b(${MONTH_WORD})\\.?(\\s+(20\\d{2}))?\\b`, "gi");
  let found: RegExpExecArray | null;
  while ((found = mention.exec(quote)) !== null) {
    if (spans.some((range) => found!.index >= range.start && found!.index < range.end)) continue;
    const month = monthIndex(found[1]);
    if (month < 0) continue;
    const year = found[3] ? Number(found[3]) : publishedAt ? Number(publishedAt.slice(0, 4)) : NaN;
    if (!Number.isFinite(year)) return null;
    return { month, year };
  }
  return null;
}

export function describePeriod(period: Period): string {
  return `${MONTH_NAMES[period.month][0].toUpperCase()}${MONTH_NAMES[period.month].slice(1)} ${period.year}`;
}

/**
 * A quote is for the right period when no mismatch can be shown. The
 * check only runs on numeric-threshold markets (CPI, NFP, unemployment,
 * turnout): those ask for one month's figure. A deadline market ("Will Go
 * 1.27.5 be released by Dec 2026?") has no threshold, and a November
 * release is a YES there, not a wrong-period quote — so it is never
 * rejected by this check.
 */
export function periodMatches(quote: string, publishedAt: string | null, anchors: Anchors): boolean {
  if (!anchors.threshold || !anchors.period) return true;
  const quoted = extractQuotePeriod(quote, publishedAt);
  if (!quoted) return true;
  return quoted.month === anchors.period.month && quoted.year === anchors.period.year;
}

export interface Anchors {
  /** Distinctive words and phrases from the question and the criteria. */
  entities: string[];
  /**
   * The entities that count double: multi-word phrases ("Federal
   * Chancellery") and acronyms written in capitals ("CPI", "BLS"). A lone
   * common word such as "swiss" counts single, so a sentence that only
   * says "Swiss" is not about the market.
   */
  strong: string[];
  /**
   * Single words that only appear as part of a longer name ("swiss" and
   * "federal" inside "Swiss Federal Statistical Office"). They add no
   * evidence on their own: the name itself is the evidence, and two
   * common words from the same name must never add up to a pass.
   */
  components: string[];
  /** Numbers named by the question or the criteria (years included). */
  numbers: number[];
  /** Dates named by the question or the criteria, as written. */
  dates: string[];
  /** The YES side's threshold, when the market states one. */
  threshold: Threshold | null;
  /** The month the market asks about ("Nov 2026"), when it names one. */
  period: Period | null;
}

export interface NumberHit {
  value: number;
  /** The unit written next to the number, "" when none. */
  unit: string;
  index: number;
  /** The number exactly as written, so a thousands separator can be told apart from a comma after it. */
  raw: string;
}

const MONTHS =
  "january|february|march|april|may|june|july|august|september|october|november|december";

export function extractNumbers(text: string): NumberHit[] {
  const hits: NumberHit[] = [];
  const time = /\b(\d+):(\d{2})(?::(\d{2}))?\b/g;
  let match: RegExpExecArray | null;
  while ((match = time.exec(text)) !== null) {
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = match[3] ? Number(match[3]) : 0;
    // A duration is written with seconds (2:03:00). A clock time such as
    // 8:30 a.m. or 12:00 UTC is not a duration: without seconds it is a
    // time of day, and 8:30 must never become 30,600 seconds.
    if (match[3] && hours < 10) {
      hits.push({ value: hours * 3600 + minutes * 60 + seconds, unit: "s", index: match.index, raw: match[0] });
    }
  }
  // "1.6 percent" is a percent, not a bare number: record it first so the
  // plain pass below does not also record the same digits without a unit.
  // "per cent" needs its own pass because the space splits the word.
  const percentWord = /(-?[\d,]+(?:\.\d+)?)\s*per\s+cent\b/gi;
  while ((match = percentWord.exec(text)) !== null) {
    if (!/\d/.test(match[1])) continue;
    const value = Number(match[1].replace(/,/g, ""));
    if (!Number.isFinite(value)) continue;
    hits.push({ value, unit: "%", index: match.index, raw: match[1] });
  }
  const percent = /(-?[\d,]+(?:\.\d+)?)\s*percent\b/gi;
  while ((match = percent.exec(text)) !== null) {
    if (!/\d/.test(match[1])) continue;
    const value = Number(match[1].replace(/,/g, ""));
    if (!Number.isFinite(value)) continue;
    const at = match.index;
    if (hits.some((hit) => hit.index === at && hit.unit === "%")) continue;
    hits.push({ value, unit: "%", index: at, raw: match[1] });
  }
  const plain = /(-?[\d,]+(?:\.\d+)?)\s*(%|seats?|articles?)?/gi;
  while ((match = plain.exec(text)) !== null) {
    if (!/\d/.test(match[1])) continue;
    const raw = match[1].replace(/,/g, "");
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    // Skip numbers that are part of a time already recorded above: the
    // "03" and "00" inside 2:03:00 are fragments, not figures.
    const at = match.index;
    if (hits.some((hit) => hit.unit === "s" && at >= hit.index && at < hit.index + hit.raw.length)) continue;
    if (hits.some((hit) => hit.index === at && hit.unit === "%")) continue;
    const unit = (match[2] ?? "").toLowerCase();
    hits.push({
      value,
      unit: unit.startsWith("seat") ? "seats" : unit.startsWith("article") ? "articles" : unit,
      index: match.index,
      raw: match[1],
    });
  }
  return hits.sort((a, b) => a.index - b.index);
}

function isYear(value: number): boolean {
  return Number.isInteger(value) && value >= 1900 && value <= 2099;
}

function parseThreshold(text: string): Threshold | null {
  const patterns: { re: RegExp; op: Threshold["op"] }[] = [
    { re: /under\s+(\d+):(\d{2}):(\d{2})/i, op: "<" },
    { re: /≥\s*([\d,]+(?:\.\d+)?)\s*(%|seats?|articles?)?/i, op: ">=" },
    { re: /at least\s*([\d,]+(?:\.\d+)?)\s*(%|seats?|articles?)?/i, op: ">=" },
    { re: /([\d,]+(?:\.\d+)?)\s*%\s*or\s+(higher|more|above|greater)/i, op: ">=" },
    { re: /([\d,]+(?:\.\d+)?)\s*or\s+(higher|more|above|greater)/i, op: ">=" },
    { re: /strictly\s+(?:more|greater)\s+than\s*([\d,]+(?:\.\d+)?)\s*(%|seats?|articles?)?/i, op: ">" },
    { re: /below\s*([\d,]+(?:\.\d+)?)\s*(%|seats?|articles?)?/i, op: "<" },
    { re: /under\s*([\d,]+(?:\.\d+)?)\s*(%|seats?|articles?)?/i, op: "<" },
    { re: /fewer than\s*([\d,]+(?:\.\d+)?)\s*(%|seats?|articles?)?/i, op: "<" },
    { re: /less than\s*([\d,]+(?:\.\d+)?)\s*(%|seats?|articles?)?/i, op: "<" },
  ];
  for (const { re, op } of patterns) {
    const match = text.match(re);
    if (!match) continue;
    if (match[2] !== undefined && match[3] !== undefined && match[0].includes(":")) {
      // A time threshold such as "under 2:03:00".
      const value = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
      return { op, value, unit: "s" };
    }
    const raw = (match[1] ?? "").replace(/,/g, "");
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    // The unit is read from the matched text itself: "%" is written in the
    // pattern, not captured, for "2.8% or higher".
    const matched = match[0].toLowerCase();
    const unit = matched.includes("%")
      ? "%"
      : /seats?/.test(matched)
        ? "seats"
        : /articles?/.test(matched)
          ? "articles"
          : "";
    return { op, value, unit };
  }
  return null;
}

export function extractAnchors(question: string, criteria = ""): Anchors {
  const text = `${question} ${criteria}`.trim();
  const entities: string[] = [];
  const strong: string[] = [];
  const seen = new Set<string>();
  // Acronyms written in capitals in the question or criteria (CPI, BLS,
  // FOMC) name the subject; a common word such as "swiss" does not.
  const acronyms = new Set((text.match(/\b[A-Z]{2,}(?:-[A-Z0-9]+)*\b/g) ?? []).map((token) => token.toLowerCase()));
  const push = (value: string) => {
    const clean = value.toLowerCase().replace(/\s+/g, " ").trim();
    if (clean.length > 2 && !seen.has(clean)) {
      seen.add(clean);
      entities.push(clean);
      if (clean.includes(" ") || acronyms.has(clean)) strong.push(clean);
    }
  };
  // Capitalised phrases name the authority or the subject
  // ("Federal Chancellery", "War Materiel Act", "Interior Ministry").
  // Phrases made of paperwork words ("Corrected Nov", "Resolution
  // Criteria") are not entities. Small words ("of" in "Bank of Canada")
  // do not disqualify a phrase.
  for (const phrase of text.match(/\b(?:[A-Z][a-z]+)(?:\s+[A-Z][a-z]+)+\b/g) ?? []) {
    const words = phrase.toLowerCase().split(/\s+/);
    if (words.some((word) => GENERIC.has(word))) continue;
    push(phrase);
  }
  // Single words: distinctive names only. Numbers, years, and paperwork
  // words are not entities — "2026", "500", and "report" must never be
  // what makes a sentence count as about the market.
  for (const word of text
    .replace(/[?]/g, "")
    .split(/\s+/)
    .map((item) => item.replace(/[^a-z0-9'-]/gi, "").toLowerCase())
    .filter(
      (item) =>
        item.length > 2 &&
        !STOPWORDS.has(item) &&
        !GENERIC.has(item) &&
        !/^\d+$/.test(item) &&
        !isYear(Number(item)),
    )) {
    push(word);
  }
  const numbers = extractNumbers(text)
    .map((hit) => hit.value)
    .filter((value, index, list) => list.indexOf(value) === index);
  const dates: string[] = [];
  for (const date of text.match(/\b20\d{2}-\d{2}-\d{2}\b/g) ?? []) dates.push(date);
  const monthName = new RegExp(`\\b(?:${MONTHS})\\s+\\d{1,2},\\s+20\\d{2}\\b`, "gi");
  for (const date of text.match(monthName) ?? []) dates.push(date);
  // The criteria spell the YES condition out first ("Yes, ≥50.0%"), so the
  // threshold is read from there when it exists, else from the question.
  let threshold: Threshold | null = null;
  if (criteria) {
    const yesStart = criteria.search(/"\s*yes/i);
    const noStart = criteria.search(/"\s*no/i);
    const yesPart = yesStart >= 0 ? criteria.slice(yesStart, noStart > yesStart ? noStart : undefined) : criteria;
    threshold = parseThreshold(yesPart) ?? parseThreshold(criteria);
  }
  threshold = threshold ?? parseThreshold(question);
  const components = [...new Set(entities.filter((entity) => entity.includes(" ")).flatMap((entity) => entity.split(" ")))];
  return {
    entities: entities.slice(0, 14),
    strong: strong.slice(0, 14),
    components,
    numbers,
    dates,
    threshold,
    period: extractTargetPeriod(question, criteria),
  };
}

export function isHatnote(quote: string): boolean {
  const lower = quote.toLowerCase();
  return HATNOTE.some((phrase) => lower.includes(phrase));
}

const YES_SIGNALS: { word: string; noun: string }[] = [
  { word: "approved", noun: "approval" },
  { word: "passed", noun: "passage" },
  { word: "adopted", noun: "adoption" },
  { word: "elected", noun: "election" },
  { word: "won", noun: "a win" },
  { word: "signed", noun: "a signing" },
  { word: "enacted", noun: "enactment" },
  { word: "released", noun: "a release" },
  { word: "published", noun: "publication" },
  { word: "voted in favor", noun: "a vote in favor" },
  { word: "voted yes", noun: "a yes vote" },
  { word: "in favour", noun: "a vote in favour" },
  { word: "in favor", noun: "a vote in favor" },
  { word: "leads", noun: "a lead" },
  { word: "ahead", noun: "a lead" },
];

const NO_SIGNALS: { word: string; noun: string }[] = [
  { word: "rejected", noun: "a rejection" },
  { word: "failed", noun: "a failure" },
  { word: "denied", noun: "a denial" },
  { word: "postponed", noun: "a postponement" },
  { word: "delayed", noun: "a delay" },
  { word: "cancelled", noun: "a cancellation" },
  { word: "canceled", noun: "a cancellation" },
  { word: "lost", noun: "a loss" },
  { word: "withdrawn", noun: "a withdrawal" },
  { word: "blocked", noun: "a block" },
  { word: "voted down", noun: "a vote against" },
  { word: "voted against", noun: "a vote against" },
  { word: "did not pass", noun: "a failed vote" },
  { word: "not approved", noun: "no approval" },
  { word: "not adopted", noun: "no adoption" },
  { word: "not elected", noun: "no election" },
  { word: "did not approve", noun: "no approval" },
  { word: "off the pace", noun: "a gap to the leader" },
  { word: "points behind", noun: "a points gap" },
  { word: "trails", noun: "a deficit" },
];

function findSignal(quote: string, signals: { word: string; noun: string }[]): { word: string; noun: string } | null {
  const lower = ` ${quote.toLowerCase()} `;
  for (const signal of signals) {
    if (lower.includes(` ${signal.word} `) || lower.includes(` ${signal.word}.`) || lower.includes(` ${signal.word},`)) {
      return signal;
    }
  }
  return null;
}

/**
 * A phrase matches as a substring. A single word matches as a whole word,
 * or — when it is at least four letters — as the start of a longer word:
 * "rain" is in "rainfall" and "price" is in "prices", but short words
 * never match inside another word, so "act" never matches "manufacturer"
 * and "war" never matches "warrant".
 */
function mentions(lower: string, entity: string): boolean {
  if (entity.includes(" ")) return lower.includes(entity);
  const escaped = entity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = entity.length >= 4 ? `\\b${escaped}\\w*\\b` : `\\b${escaped}\\b`;
  return new RegExp(pattern).test(lower);
}

export interface Relevance {
  score: number;
  /** Anchor entities the quote actually names. */
  entities: string[];
  hasNumber: boolean;
  hasDate: boolean;
  hasOutcome: boolean;
  hatnote: boolean;
  ok: boolean;
}

export function relevance(quote: string, anchors: Anchors): Relevance {
  const lower = quote.toLowerCase();
  const hatnote = isHatnote(quote);
  const entities = anchors.entities.filter((entity) => mentions(lower, entity));
  const numbers = extractNumbers(quote).filter((hit) => !isYear(hit.value));
  const hasNumber = numbers.length > 0;
  const hasDate =
    /\b20\d{2}-\d{2}-\d{2}\b/.test(lower) ||
    new RegExp(`\\b(?:${MONTHS})\\s+\\d{1,2},\\s+20\\d{2}\\b`).test(lower) ||
    /\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\s+20\d{2}\b/.test(lower);
  const hasOutcome = findSignal(quote, YES_SIGNALS) !== null || findSignal(quote, NO_SIGNALS) !== null;
  const score = Math.min(entities.length, 2) * 2 + (hasNumber ? 1 : 0) + (hasDate ? 1 : 0) + (hasOutcome ? 1 : 0);
  // A quote is evidence only when it names the market and carries something
  // checkable: a figure, a date, or an outcome word. Naming the entity
  // alone ("Switzerland is a country...") is not a dated fact. The naming
  // has to add up: a strong entity (a phrase or an acronym) counts double,
  // a common word counts single, and a word that only appears as part of a
  // longer name counts as one point of corroboration, and only when the
  // quote already names something else from the market — one "Swiss" plus
  // a stray percent, or "Swiss" plus "Federal" from the same office name,
  // is a sentence about something Swiss, not about this market.
  const strong = new Set(anchors.strong);
  const components = new Set(anchors.components);
  let weight = 0;
  let sawComponent = false;
  for (const entity of entities) {
    if (strong.has(entity)) weight += 2;
    else if (!entity.includes(" ") && components.has(entity)) sawComponent = true;
    else weight += 1;
  }
  if (weight >= 1 && sawComponent) weight += 1;
  const ok = !hatnote && weight >= 2 && (hasNumber || hasDate || hasOutcome);
  return { score, entities, hasNumber, hasDate, hasOutcome, hatnote, ok };
}

export function isRelevant(quote: string, anchors: Anchors): boolean {
  return relevance(quote, anchors).ok;
}

function compare(value: number, threshold: Threshold): boolean {
  switch (threshold.op) {
    case ">=":
      return value >= threshold.value;
    case "<":
      return value < threshold.value;
    case ">":
      return value > threshold.value;
    case "<=":
      return value <= threshold.value;
  }
}

/** The number in the quote that can be compared with the threshold, if any. */
function findThresholdNumber(quote: string, threshold: Threshold): NumberHit | null {
  const candidates = extractNumbers(quote).filter((hit) => !isYear(hit.value));
  if (threshold.unit === "%") {
    return candidates.find((hit) => hit.unit === "%") ?? null;
  }
  if (threshold.unit === "s") {
    return candidates.find((hit) => hit.unit === "s") ?? null;
  }
  if (threshold.unit === "seats" || threshold.unit === "articles") {
    const withUnit = candidates.find((hit) => hit.unit === threshold.unit);
    if (withUnit) return withUnit;
    // "55 seats" is written with the unit a few words away, so also accept a
    // bare number near the unit word.
    const lower = quote.toLowerCase();
    const word = threshold.unit === "seats" ? "seat" : "article";
    for (const hit of candidates) {
      const window = lower.slice(Math.max(0, hit.index - 30), hit.index + 30);
      if (window.includes(word)) return hit;
    }
    return null;
  }
  // A plain count (NFP): only a number near the threshold counts, so a stray
  // day number such as 29 never decides the side.
  const near = candidates.filter(
    (hit) => Math.abs(Math.log10(Math.max(1, hit.value) / Math.max(1, threshold.value))) <= 2,
  );
  return near[0] ?? null;
}

function fmt(value: number, unit: string): string {
  if (unit === "s") {
    const hours = Math.floor(value / 3600);
    const minutes = Math.floor((value % 3600) / 60);
    const seconds = Math.round(value % 60);
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  const text = Number.isInteger(value) ? value.toLocaleString("en-US") : String(value);
  return `${text}${unit}`;
}

export function determineSide(
  quote: string,
  anchors: Anchors,
): { side: Side; reason: string } | null {
  const threshold = anchors.threshold;
  if (threshold) {
    const hit = findThresholdNumber(quote, threshold);
    if (!hit) return null;
    const met = compare(hit.value, threshold);
    const side: Side = met ? "YES" : "NO";
    const relation =
      threshold.op === ">=" || threshold.op === ">"
        ? met
          ? "at or above"
          : "below"
        : met
          ? "below"
          : "at or above";
    return {
      side,
      reason: `The excerpt reports ${fmt(hit.value, threshold.unit)}, ${relation} the ${fmt(threshold.value, threshold.unit)} threshold, so ${side}.`,
    };
  }
  const yes = findSignal(quote, YES_SIGNALS);
  const no = findSignal(quote, NO_SIGNALS);
  if (yes && !no) return { side: "YES", reason: `The excerpt reports ${yes.noun}, so YES.` };
  if (no && !yes) return { side: "NO", reason: `The excerpt reports ${no.noun}, so NO.` };
  return null;
}
