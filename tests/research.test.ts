import { describe, expect, it } from "vitest";
import { pickMarkets } from "../src/picker/pick.js";
import {
  extractQuote,
  findDate,
  gdeltDate,
  htmlToText,
  keywords,
  looksPaywalled,
  researchMarkets,
} from "../src/researcher/research.js";
import { extractAnchors } from "../src/researcher/signals.js";
import { parseMarketFeed } from "../src/watcher/markets.js";
import { sampleMarkets, SAMPLE_NOW } from "../src/watcher/fixtures.js";
import type { PickerMarket } from "../src/types.js";

describe("research helpers", () => {
  it("extracts a dated sentence and ignores a paywall boilerplate quote", () => {
    const text = "Intro. On January 2, 2026 the agency published the October figure at 3.1 percent for the sample city. Tail.";
    expect(extractQuote(text, ["figure"])).toMatch(/3\.1 percent/);
    expect(looksPaywalled("Please subscribe to continue reading this story.")).toBe(true);
    expect(gdeltDate("20261116T120000Z")).toBe("2026-11-16T00:00:00.000Z");
    expect(keywords("Will the sample city publish a figure?").length).toBeGreaterThan(0);
    expect(htmlToText("<p>Hello&amp;there</p>")).toBe("Hello&there");
  });

  it("reads a European date and dates the note from the quote, not the page", async () => {
    expect(findDate("29 October 2026")).toBe("2026-10-29T00:00:00.000Z");
    expect(findDate("29 Oct 2026")).toBe("2026-10-29T00:00:00.000Z");
    const page = "https://agency.example/october";
    const html =
      "<footer>Archive: 27 November 2025.</footer><p>On 29 October 2026 the agency published the October figure at 3.1 percent for the sample city.</p>";
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const href = String(input);
      if (href === page) return new Response(html, { status: 200 });
      return new Response("no", { status: 404 });
    }) as typeof fetch;
    const market: PickerMarket = {
      address: "0xcity",
      question: "Will the sample city publish a figure?",
      shortName: "City",
      status: "open",
      oddsYes: 0.4,
      forecasterYes: null,
      evidenceCutoffAt: "2026-12-01T00:00:00.000Z",
      closesAt: null,
      rewardPotUsd: 10,
      dataSources: [page],
      resolutionCriteria: "",
    };
    const found = await researchMarkets(pickMarkets([market], [], SAMPLE_NOW), { fetchImpl, llm: null });
    expect(found.drafts).toHaveLength(1);
    expect(found.drafts[0].publishedAt).toBe("2026-10-29T00:00:00.000Z");
    expect(found.drafts[0].note).toMatch(/^As of 2026-10-29:/);
  });

  it("skips navigation text and takes the sentence that decides the side", () => {
    const bls = extractAnchors(
      "Will the BLS Employment Situation for Nov 2026 (Dec 4) report a first-print NFP change of +90,000 or more?",
    );
    const text =
      "Employment Situation Summary - 2026 M10 Results Skip to Content An official website of the United States government. " +
      "Total nonfarm payroll employment increased by 119,000 in October, the BLS said. The unemployment rate was little changed.";
    expect(extractQuote(text, ["employment"], bls)).toMatch(/119,000/);
  });

  it("copies a quote from a public page and invents nothing when the page has no date", async () => {
    const page = "https://agency.example/october";
    const html = "<p>On January 2, 2026 the agency published the October figure at 3.1 percent for the sample city.</p>";
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const href = String(input);
      if (href === page) return new Response(html, { status: 200 });
      return new Response("no", { status: 404 });
    }) as typeof fetch;
    const market: PickerMarket = {
      address: "0xcity",
      question: "Will the sample city publish a figure?",
      shortName: "City",
      status: "open",
      oddsYes: 0.4,
      forecasterYes: null,
      evidenceCutoffAt: "2026-12-01T00:00:00.000Z",
      closesAt: null,
      rewardPotUsd: 10,
      dataSources: [page],
      resolutionCriteria: "",
    };
    const found = await researchMarkets(pickMarkets([market], [], SAMPLE_NOW), { fetchImpl, llm: null });
    expect(found.drafts).toHaveLength(1);
    expect(found.drafts[0].quote).toMatch(/3\.1 percent/);
    expect(found.drafts[0].sample).toBe(false);
    expect(found.drafts[0].note).toContain(found.drafts[0].quote);
    // The side is decided from the evidence, not left for a human.
    expect(found.drafts[0].side).toBe("YES");
    expect(found.drafts[0].rationale).toMatch(/publication/);
    expect(found.drafts[0].note).toMatch(/^As of 2026-01-02:/);
    expect(found.drafts[0].note).toContain("Side: YES");

    const undated = await researchMarkets(
      pickMarkets([{ ...market, dataSources: ["https://agency.example/undated"] }], [], SAMPLE_NOW),
      {
        fetchImpl: (async (input: RequestInfo | URL) => {
          const href = String(input);
          if (href.endsWith("/undated")) return new Response("<p>The agency published the October figure at 3.1 percent for the sample city yesterday.</p>", { status: 200 });
          return new Response("no", { status: 404 });
        }) as typeof fetch,
        llm: null,
      },
    );
    expect(undated.drafts).toHaveLength(0);
    expect(undated.empty).toBe(1);
  });
});

describe("market feed", () => {
  it("reads the starter shape and a few likely aliases", () => {
    const parsed = parseMarketFeed({
      markets: [
        { address: "0x1", question: "Will it happen?", status: "open", odds: { yes: 37, no: 63 }, evidenceCutoffAt: "2026-12-01T00:00:00.000Z", dataSources: ["https://example.invalid/a"] },
        { marketAddress: "0x2", title: "Alias question", yesPrice: 0.4, evidence_cutoff: "2026-12-02T00:00:00.000Z" },
      ],
    });
    expect(parsed[0].oddsYes).toBe(37);
    expect(parsed[0].dataSources).toEqual(["https://example.invalid/a"]);
    expect(parsed[1].address).toBe("0x2");
    expect(parsed[1].oddsYes).toBe(0.4);
    expect(parsed[1].evidenceCutoffAt).toBe("2026-12-02T00:00:00.000Z");
  });

  it("picks four sample markets and skips the other fourteen", () => {
    const markets = sampleMarkets();
    expect(markets).toHaveLength(18);
    const picked = pickMarkets(markets, [], SAMPLE_NOW);
    expect(picked.map((item) => item.market.shortName)).toEqual([
      "Imaginary Island",
      "Fictional City",
      "Imaginary League",
      "World coffee",
    ]);
  });
});

describe("research quality", () => {
  const swissMarket = (dataSources: string[]): PickerMarket => ({
    address: "0xswiss",
    question: "Will turnout in Switzerland's federal vote of Nov 29, 2026 be at least 50.0%, per the Federal Chancellery?",
    shortName: "Swiss turnout",
    status: "open",
    oddsYes: 0.52,
    forecasterYes: null,
    evidenceCutoffAt: "2026-11-28T06:00:00.000Z",
    closesAt: "2026-11-29T06:00:00.000Z",
    rewardPotUsd: 20,
    dataSources,
    resolutionCriteria:
      `"Yes, ≥50.0%": Wins if the Federal Chancellery's official turnout figure for Switzerland's federal vote of November 29, 2026 is 50.0% or higher. ` +
      `"No, <50.0%": Wins if the figure is below 50.0%.`,
  });

  const officialPage = "https://bk.admin.ch/turnout";
  const officialHtml =
    "<p>On November 26, 2026 the Federal Chancellery reported turnout of 47.2% in the last federal vote.</p>";
  const wikiPage = "https://en.wikipedia.org/wiki/Swiss_federal_vote";
  const wikiHtml = "<p>On November 26, 2026 Swiss voters cast ballots in the federal vote.</p>";

  function mockFetch(pages: Record<string, string>): typeof fetch {
    return (async (input: RequestInfo | URL) => {
      const href = String(input);
      if (pages[href]) return new Response(pages[href], { status: 200 });
      if (href.includes("w/api.php") && href.includes("list=search")) {
        return new Response(JSON.stringify({ query: { search: [{ title: "Swiss federal vote" }] } }), { status: 200 });
      }
      if (href.includes("w/api.php") && href.includes("prop=revisions")) {
        return new Response(
          JSON.stringify({
            query: { pages: { "1": { fullurl: wikiPage, revisions: [{ timestamp: "2026-11-26T00:00:00.000Z" }] } } },
          }),
          { status: 200 },
        );
      }
      return new Response("no", { status: 404 });
    }) as typeof fetch;
  }

  it("reads the market's own resolution source first, Wikipedia only as support", async () => {
    const found = await researchMarkets(pickMarkets([swissMarket([officialPage])], [], SAMPLE_NOW), {
      fetchImpl: mockFetch({ [officialPage]: officialHtml, [wikiPage]: wikiHtml }),
      llm: null,
    });
    expect(found.drafts).toHaveLength(1);
    expect(found.drafts[0].kind).toBe("official");
    expect(found.drafts[0].links[0].url).toBe(officialPage);
    expect(found.drafts[0].links[1].url).toBe(wikiPage);
    expect(found.drafts[0].side).toBe("NO");
    expect(found.drafts[0].rationale).toMatch(/47\.2%.*50% threshold/);
    expect(found.drafts[0].note).toMatch(/^As of 2026-11-26:/);
    expect(found.drafts[0].note).toContain(officialPage);
  });

  it("never drafts from Wikipedia alone", async () => {
    const found = await researchMarkets(pickMarkets([swissMarket([])], [], SAMPLE_NOW), {
      fetchImpl: mockFetch({ [wikiPage]: wikiHtml }),
      llm: null,
    });
    expect(found.drafts).toHaveLength(0);
    expect(found.empty).toBe(1);
  });

  it("rejects the Texas hatnote instead of drafting it", async () => {
    const page = "https://bk.admin.ch/turnout";
    const html =
      "<p>Published on November 27, 2026. Not to be confused with 2026 Texas Senate election. This page lists election results from around the world.</p>";
    const found = await researchMarkets(pickMarkets([swissMarket([page])], [], SAMPLE_NOW), {
      fetchImpl: mockFetch({ [page]: html }),
      llm: null,
    });
    expect(found.drafts).toHaveLength(0);
    expect(found.rejected).toBe(1);
  });

  it("rejects October jobs data for a November jobs market", async () => {
    const page = "https://www.bls.gov/news.release/empsit.nr0.htm";
    const market: PickerMarket = {
      address: "0xbls",
      question: "Will the BLS Employment Situation for Nov 2026 (Dec 4) report a first-print NFP change of +90,000 or more?",
      shortName: "BLS NFP",
      status: "open",
      oddsYes: 0.5,
      forecasterYes: null,
      evidenceCutoffAt: "2026-12-04T06:00:00.000Z",
      closesAt: "2026-12-04T06:00:00.000Z",
      rewardPotUsd: 20,
      dataSources: [page],
      resolutionCriteria: "",
    };
    const html =
      "<p>On November 6, 2026 the Bureau published the October Employment Situation. " +
      "(Monthly revisions result from additional reports received from businesses since the last published estimates.) " +
      "The Employment Situation for November 2026 is scheduled to be published on Friday, December 4, 2026, at 8:30 a.m.</p>";
    const found = await researchMarkets(pickMarkets([market], [], SAMPLE_NOW), {
      fetchImpl: mockFetch({ [page]: html }),
      llm: null,
    });
    expect(found.drafts).toHaveLength(0);
    // The October reference is caught by the period check, not left
    // undecided: the figure is real, it is just last month's.
    expect(found.wrongPeriod).toBe(1);
    expect(found.undecided).toBe(0);
  });

  it("leaves a November market undecided when the excerpt has no figure", async () => {
    const page = "https://www.bls.gov/news.release/empsit.nr0.htm";
    const market: PickerMarket = {
      address: "0xbls",
      question: "Will the BLS Employment Situation for Nov 2026 (Dec 4) report a first-print NFP change of +90,000 or more?",
      shortName: "BLS NFP",
      status: "open",
      oddsYes: 0.5,
      forecasterYes: null,
      evidenceCutoffAt: "2026-12-04T06:00:00.000Z",
      closesAt: "2026-12-04T06:00:00.000Z",
      rewardPotUsd: 20,
      dataSources: [page],
      resolutionCriteria: "",
    };
    const html =
      "<p>The Employment Situation for November 2026 is scheduled to be published on Friday, December 4, 2026, at 8:30 a.m.</p>";
    const found = await researchMarkets(pickMarkets([market], [], SAMPLE_NOW), {
      fetchImpl: mockFetch({ [page]: html }),
      llm: null,
    });
    expect(found.drafts).toHaveLength(0);
    expect(found.undecided).toBe(1);
  });

  it("rejects October CPI data for a November CPI market", async () => {
    const page = "https://www.bfs.admin.ch/en/press-releases";
    const market: PickerMarket = {
      address: "0xfso",
      question: "Will Swiss FSO report Nov 2026 CPI YoY inflation ≥1.6% in its Dec 2 release?",
      shortName: "FSO CPI",
      status: "open",
      oddsYes: 0.5,
      forecasterYes: null,
      evidenceCutoffAt: "2026-12-02T06:00:00.000Z",
      closesAt: "2026-12-02T06:00:00.000Z",
      rewardPotUsd: 20,
      dataSources: [page],
      resolutionCriteria:
        `"Yes, ≥1.6%": Wins if the Swiss Federal Statistical Office reports November 2026 CPI YoY inflation of 1.6% or higher. ` +
        `"No, <1.6%": Wins if the figure is below 1.6%.`,
    };
    const html =
      "<p>Swiss CPI inflation was 0.2% in October, the Federal Statistical Office said on October 29, 2026.</p>";
    const found = await researchMarkets(pickMarkets([market], [], SAMPLE_NOW), {
      fetchImpl: mockFetch({ [page]: html }),
      llm: null,
    });
    expect(found.drafts).toHaveLength(0);
    expect(found.wrongPeriod).toBe(1);
  });

  it("researches past four empty picks until two drafts exist", async () => {
    // Four events that have not happened yet: their pages 404, so nothing
    // decidable comes back. The two decidable markets sit 5th and 6th in
    // the pick order (odds 0.52 / 0.45, behind the 0.50 duds).
    const dud = (address: string, question: string): PickerMarket => ({
      address,
      question,
      shortName: question.slice(0, 20),
      status: "open",
      oddsYes: 0.5,
      forecasterYes: null,
      evidenceCutoffAt: "2026-11-28T06:00:00.000Z",
      closesAt: "2026-11-29T06:00:00.000Z",
      rewardPotUsd: 20,
      dataSources: [`https://example.invalid/${address}`],
      resolutionCriteria: "",
    });
    const destatisPage = "https://destatis.de/cpi";
    const destatisMarket: PickerMarket = {
      address: "0xdestatis",
      question: "Will Destatis's preliminary German CPI (VPI) annual rate for Nov 2026, published 2026-11-30, be 2.8% or higher?",
      shortName: "Destatis CPI",
      status: "open",
      oddsYes: 0.45,
      forecasterYes: null,
      evidenceCutoffAt: "2026-11-30T06:00:00.000Z",
      closesAt: "2026-11-30T06:00:00.000Z",
      rewardPotUsd: 20,
      dataSources: [destatisPage],
      resolutionCriteria: "",
    };
    const markets = [
      dud("0xmarathon", "Will the men's winner of the Valencia Marathon on Dec 6, 2026 finish in under 2:03:00?"),
      dud("0xarc", "Will Yi-Chia Chen rank 1st on the ARC-AGI-3 Kaggle final private leaderboard?"),
      dud("0xgo", "Will Go 1.27.5 be released by Dec 2026?"),
      dud("0xnode", "Will Node.js v26.14.0 be released by Dec 2026?"),
      swissMarket([officialPage]),
      destatisMarket,
    ];
    const found = await researchMarkets(pickMarkets(markets, [], SAMPLE_NOW), {
      fetchImpl: mockFetch({
        [officialPage]: officialHtml,
        [destatisPage]: "<p>On November 30, 2026 Destatis reported the November CPI annual rate at 2.9%.</p>",
        [wikiPage]: wikiHtml,
      }),
      llm: null,
    });
    expect(found.drafts).toHaveLength(2);
    expect(found.drafts.map((draft) => draft.marketAddress).sort()).toEqual(["0xdestatis", "0xswiss"]);
    expect(found.drafts.find((draft) => draft.marketAddress === "0xdestatis")?.side).toBe("YES");
    expect(found.drafts.find((draft) => draft.marketAddress === "0xswiss")?.side).toBe("NO");
    expect(found.empty).toBe(4);
  });
});
