import { describe, expect, it } from "vitest";
import { evaluateGates } from "../src/gates/quality.js";
import type { Draft, GateHistoryItem } from "../src/types.js";

const QUOTE = "The agency published the October figure at 3.1 percent for the sample city after the revision on the public site.";

function draft(overrides: Partial<Draft> = {}): Draft {
  const quote = overrides.quote ?? QUOTE;
  const links = overrides.links ?? [{ url: "https://agency.example/october", label: "agency.example" }];
  return {
    id: "draft-1",
    marketAddress: "0xabc",
    question: "Will the October figure for the sample city be above 3 percent?",
    shortName: "October",
    side: "YES",
    oddsYes: 0.42,
    quote,
    rationale: "The excerpt is copied from the page.",
    links,
    sourceHost: "agency.example",
    publishedAt: "2026-11-16T00:00:00.000Z",
    collectedLabel: "16 Nov 09:00",
    kind: "news",
    requiresScreenshot: false,
    plainFetch: "ok",
    files: [],
    preview: null,
    sample: false,
    status: "pending",
    idempotencyKey: null,
    pdfSkipped: null,
    createdAt: "2026-11-16T00:00:00.000Z",
    note: `As of 2026-11-16. Side: YES.\n${quote}\nSource:\n${links[0].url}`,
    ...overrides,
  };
}

function past(overrides: Partial<GateHistoryItem> = {}): GateHistoryItem {
  return {
    marketAddress: "0xabc",
    side: "YES",
    quote: "A different earlier fact about the revision process and its public table.",
    note: "A different earlier fact about the revision process and its public table.",
    links: ["https://agency.example/older"],
    countsTowardCap: true,
    ...overrides,
  };
}

describe("quality gates", () => {
  it("passes a dated, fetchable, one-sided quote", () => {
    const report = evaluateGates(draft(), []);
    expect(report.ok).toBe(true);
  });

  it("requires a quote, a date, and a quote inside the note", () => {
    expect(evaluateGates(draft({ quote: "too short", note: "too short" }), []).ok).toBe(false);
    expect(evaluateGates(draft({ publishedAt: null }), []).checks.find((check) => check.id === "date")?.ok).toBe(false);
    expect(evaluateGates(draft({ note: "As of 2026-11-16. Side: YES.\nSource:\nhttps://agency.example/october" }), []).checks.find((check) => check.id === "note")?.ok).toBe(false);
  });

  it("requires a screenshot for X, Reddit, and paywalled pages", () => {
    const shot = { id: "screenshot", role: "screenshot" as const, name: "shot.png", type: "image/png", size: 1024, path: "files/shot.png" };
    expect(evaluateGates(draft({ kind: "x", requiresScreenshot: true, links: [{ url: "https://x.com/post/1", label: "x.com" }], plainFetch: "failed" }), []).ok).toBe(false);
    expect(evaluateGates(draft({ kind: "reddit", requiresScreenshot: true, links: [{ url: "https://reddit.com/r/test", label: "reddit.com" }] }), []).ok).toBe(false);
    expect(evaluateGates(draft({ kind: "paywall", requiresScreenshot: true, plainFetch: "ok" }), []).checks.find((check) => check.id === "screenshot")?.ok).toBe(false);
    const passed = evaluateGates(
      draft({
        kind: "x",
        requiresScreenshot: true,
        links: [{ url: "https://x.com/post/1", label: "x.com" }],
        plainFetch: "failed",
        files: [shot],
        note: `As of 2026-11-16. Side: YES.\n${QUOTE}\nSource:\nhttps://x.com/post/1`,
      }),
      [],
    );
    expect(passed.ok).toBe(true);
  });

  it("blocks a repeated link, the opposite side, and a full market cap", () => {
    expect(evaluateGates(draft(), [past({ links: ["https://agency.example/october"] })]).checks.find((check) => check.id === "dedupe")?.ok).toBe(false);
    expect(evaluateGates(draft({ side: "NO", note: `As of 2026-11-16. Side: NO.\n${QUOTE}` }), [past({ side: "YES" })]).checks.find((check) => check.id === "side")?.ok).toBe(false);
    const full = [past(), past({ links: ["https://agency.example/two"] }), past({ links: ["https://agency.example/three"] })];
    expect(evaluateGates(draft(), full).checks.find((check) => check.id === "cap")?.ok).toBe(false);
  });

  it("holds Approve when the quote is not about this market", () => {
    const report = evaluateGates(
      draft({
        quote: "Not to be confused with the 2026 Texas Senate election, this page is about another vote entirely.",
        note: `As of 2026-11-16: Not to be confused with the 2026 Texas Senate election, this page is about another vote entirely.\nSide: YES.\nSource:\nhttps://agency.example/october`,
      }),
      [],
    );
    expect(report.checks.find((check) => check.id === "relevance")?.ok).toBe(false);
    expect(report.ok).toBe(false);
    expect(evaluateGates(draft(), []).checks.find((check) => check.id === "relevance")?.ok).toBe(true);
  });

  it("holds Approve when the quote is for a different month than the market asks", () => {
    const octoberQuote =
      "Swiss CPI inflation was 0.2% in October, the Federal Statistical Office said on October 29, 2026.";
    const report = evaluateGates(
      draft({
        question: "Will Swiss FSO report Nov 2026 CPI YoY inflation ≥1.6% in its Dec 2 release?",
        quote: octoberQuote,
        publishedAt: "2026-10-29T00:00:00.000Z",
        note: `As of 2026-10-29. Side: NO.\n${octoberQuote}\nSource:\nhttps://agency.example/october`,
      }),
      [],
    );
    expect(report.checks.find((check) => check.id === "period")?.ok).toBe(false);
    expect(report.ok).toBe(false);
    expect(evaluateGates(draft(), []).checks.find((check) => check.id === "period")?.ok).toBe(true);
  });

  it("holds Approve when there are more than 3 files or a disallowed type", () => {
    const file = (id: string, name: string, size = 1024) => ({ id, role: "attachment" as const, name, type: "text/plain", size, path: `files/${name}` });
    expect(evaluateGates(draft({ files: [file("a", "a.txt"), file("b", "b.txt"), file("c", "c.txt"), file("d", "d.txt")] }), []).checks.find((check) => check.id === "files")?.ok).toBe(false);
    expect(evaluateGates(draft({ files: [file("a", "notes.exe")] }), []).ok).toBe(false);
    // WebP, DOC, and DOCX are allowed by the published guide.
    expect(evaluateGates(draft({ files: [file("a", "shot.webp")] }), []).checks.find((check) => check.id === "files")?.ok).toBe(true);
    expect(evaluateGates(draft({ files: [file("a", "notes.docx")] }), []).checks.find((check) => check.id === "files")?.ok).toBe(true);
  });

  it("counts the note, each link, and each file as one item, at most 3", () => {
    const file = (id: string, name: string) => ({ id, role: "attachment" as const, name, type: "text/plain", size: 1024, path: `files/${name}` });
    const pdf = { id: "pdf", role: "evidence-pdf" as const, name: "evidence-note.pdf", type: "application/pdf", size: 2048, path: "files/draft-1.pdf" };
    // Note + 1 link + PDF = 3 items: passes.
    expect(evaluateGates(draft({ files: [pdf] }), []).checks.find((check) => check.id === "items")?.ok).toBe(true);
    // Note + 2 links, no files = 3 items: passes.
    const twoLinks = draft({
      links: [
        { url: "https://agency.example/october", label: "agency.example" },
        { url: "https://agency.example/november", label: "agency.example" },
      ],
      note: `As of 2026-11-16. Side: YES.\n${QUOTE}\nSource:\nhttps://agency.example/october\nhttps://agency.example/november`,
    });
    expect(evaluateGates(twoLinks, []).checks.find((check) => check.id === "items")?.ok).toBe(true);
    // Note + 2 links + PDF = 4 items: the old default, now refused.
    expect(evaluateGates(draft({ files: [pdf], links: [
      { url: "https://agency.example/october", label: "agency.example" },
      { url: "https://agency.example/november", label: "agency.example" },
    ] }), []).checks.find((check) => check.id === "items")?.ok).toBe(false);
    // Note + 1 link + 2 files = 4 items: refused as well.
    expect(evaluateGates(draft({ files: [pdf, file("a", "a.txt")] }), []).checks.find((check) => check.id === "items")?.ok).toBe(false);
  });

  it("holds Approve when the note is longer than 8,000 characters", () => {
    const longQuote = `${QUOTE} ${"The figure was revised after the release. ".repeat(200)}`;
    const longNote = `As of 2026-11-16. Side: YES.\n${longQuote}\nSource:\nhttps://agency.example/october`;
    expect(longNote.length).toBeGreaterThan(8000);
    expect(evaluateGates(draft({ quote: longQuote, note: longNote }), []).checks.find((check) => check.id === "note-length")?.ok).toBe(false);
    expect(evaluateGates(draft(), []).checks.find((check) => check.id === "note-length")?.ok).toBe(true);
  });

  it("holds Approve when the files total more than 10 MB, or a size is unknown", () => {
    const file = (id: string, name: string, size?: number) => ({ id, role: "attachment" as const, name, type: "text/plain", size, path: `files/${name}` });
    expect(evaluateGates(draft({ files: [file("a", "a.txt", 11 * 1024 * 1024)] }), []).checks.find((check) => check.id === "files-size")?.ok).toBe(false);
    expect(evaluateGates(draft({ files: [file("a", "a.txt", 6 * 1024 * 1024), file("b", "b.txt", 6 * 1024 * 1024)] }), []).checks.find((check) => check.id === "files-size")?.ok).toBe(false);
    expect(evaluateGates(draft({ files: [file("a", "a.txt", 1024)] }), []).checks.find((check) => check.id === "files-size")?.ok).toBe(true);
    expect(evaluateGates(draft({ files: [file("a", "a.txt")] }), []).checks.find((check) => check.id === "files-size")?.ok).toBe(false);
  });

  it("rejects Elections Canada navigation about a different by-election date", () => {
    const quote =
      "Election Night Results - Electoral Districts Go to content Go to navigation Go to footer Home Help (opens new window) Français August 31, 2026 By-elections Election Results --> Message Board (click to expand collapse ) The validated results for the August 31, 2026 by-elections are posted here.";
    const report = evaluateGates(
      draft({
        question: "Will the Liberals win at least 4 of the 6 Dec 7, 2026 federal by-elections, per Elections Canada's results?",
        quote,
        publishedAt: "2026-09-01T00:00:00.000Z",
        links: [
          { url: "https://enr.elections.ca/electoral-districts", label: "enr.elections.ca" },
          { url: "https://www.elections.ca/", label: "elections.ca" },
        ],
        note: `As of 2026-09-01. Side: YES.\n${quote}\nSource:\nhttps://enr.elections.ca/electoral-districts`,
      }),
      [],
    );
    const boilerplate = report.checks.find((check) => check.id === "boilerplate");
    const period = report.checks.find((check) => check.id === "period");
    expect(boilerplate?.ok).toBe(false);
    expect(boilerplate?.detail).toMatch(/navigation/i);
    expect(period?.ok).toBe(false);
    expect(period?.detail).toMatch(/August 31, 2026/);
    expect(period?.detail).toMatch(/December 7, 2026/);
    expect(report.ok).toBe(false);
  });

  it("rejects a Philstar headline list with Wikipedia as a supporting link", () => {
    const quote =
      "Alvarez, SJ Headlines DND, DMW warn vs Russia jobs luring Pinoys to war zones By Rhodina Villanueva Headlines Senate wraps up budget debates; bloodbath looms By Neil Jayson Servallos Headlines China not opposed to Philippines defense partnerships, but...";
    const report = evaluateGates(
      draft({
        question: "Will PSA report Philippine Nov 2026 headline inflation at ≥7.8% in its Dec 4, 2026 release?",
        quote,
        publishedAt: "2026-11-29T00:00:00.000Z",
        links: [
          { url: "https://www.philstar.com/headlines", label: "philstar.com" },
          { url: "https://en.wikipedia.org/wiki/Inflation", label: "en.wikipedia.org" },
        ],
        note: `As of 2026-11-29. Side: YES.\n${quote}\nSource:\nhttps://www.philstar.com/headlines`,
      }),
      [],
    );
    const boilerplate = report.checks.find((check) => check.id === "boilerplate");
    const relevance = report.checks.find((check) => check.id === "relevance");
    const period = report.checks.find((check) => check.id === "period");
    const source = report.checks.find((check) => check.id === "source");
    expect(boilerplate?.ok).toBe(false);
    expect(boilerplate?.detail).toMatch(/headline/i);
    expect(relevance?.ok).toBe(false);
    expect(period?.ok).toBe(false);
    expect(period?.detail).toMatch(/no concrete number or date/i);
    expect(source?.ok).toBe(true);
    expect(report.ok).toBe(false);
  });

  it("passes a dated, relevant PSA inflation excerpt", () => {
    const quote =
      "The Philippine Statistics Authority (PSA) reported November 2026 headline inflation at 8.1 percent in its December 4, 2026 release.";
    const report = evaluateGates(
      draft({
        question: "Will PSA report Philippine Nov 2026 headline inflation at ≥7.8% in its Dec 4, 2026 release?",
        quote,
        publishedAt: "2026-12-04T00:00:00.000Z",
        links: [{ url: "https://psa.gov.ph/statistics/headline-inflation", label: "psa.gov.ph" }],
        note: `As of 2026-12-04. Side: YES.\n${quote}\nSource:\nhttps://psa.gov.ph/statistics/headline-inflation`,
      }),
      [],
    );
    expect(report.checks.find((check) => check.id === "boilerplate")?.ok).toBe(true);
    expect(report.checks.find((check) => check.id === "relevance")?.ok).toBe(true);
    expect(report.checks.find((check) => check.id === "period")?.ok).toBe(true);
    expect(report.checks.find((check) => check.id === "source")?.ok).toBe(true);
    expect(report.ok).toBe(true);
  });

  it("holds Approve when Wikipedia is the only or main source", () => {
    const quote =
      "The Philippine Statistics Authority (PSA) reported November 2026 headline inflation at 8.1 percent in its December 4, 2026 release.";
    const wikiOnly = evaluateGates(
      draft({
        question: "Will PSA report Philippine Nov 2026 headline inflation at ≥7.8% in its Dec 4, 2026 release?",
        quote,
        publishedAt: "2026-12-04T00:00:00.000Z",
        links: [{ url: "https://en.wikipedia.org/wiki/Inflation", label: "en.wikipedia.org" }],
        note: `As of 2026-12-04. Side: YES.\n${quote}\nSource:\nhttps://en.wikipedia.org/wiki/Inflation`,
      }),
      [],
    );
    expect(wikiOnly.checks.find((check) => check.id === "source")?.ok).toBe(false);
    expect(wikiOnly.checks.find((check) => check.id === "source")?.detail).toMatch(/Wikipedia/i);
    expect(wikiOnly.ok).toBe(false);
    const wikiSecond = evaluateGates(
      draft({
        question: "Will PSA report Philippine Nov 2026 headline inflation at ≥7.8% in its Dec 4, 2026 release?",
        quote,
        publishedAt: "2026-12-04T00:00:00.000Z",
        links: [
          { url: "https://psa.gov.ph/statistics/headline-inflation", label: "psa.gov.ph" },
          { url: "https://en.wikipedia.org/wiki/Inflation", label: "en.wikipedia.org" },
        ],
        note: `As of 2026-12-04. Side: YES.\n${quote}\nSource:\nhttps://psa.gov.ph/statistics/headline-inflation`,
      }),
      [],
    );
    expect(wikiSecond.checks.find((check) => check.id === "source")?.ok).toBe(true);
    expect(wikiSecond.ok).toBe(true);
  });
});
