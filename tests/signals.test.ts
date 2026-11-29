import { describe, expect, it } from "vitest";
import { determineSide, extractAnchors, extractNumbers, extractQuotePeriod, extractTargetPeriod, isRelevant, periodMatches, relevance } from "../src/researcher/signals.js";

const SWISS_TURNOUT_Q =
  "Will turnout in Switzerland's federal vote of Nov 29, 2026 be at least 50.0%, per the Federal Chancellery?";
const SWISS_TURNOUT_C = `Resolution criteria:
- "Yes, ≥50.0%": Wins if the Federal Chancellery's official turnout figure for Switzerland's federal vote of November 29, 2026, published strictly after 2026-11-24T09:06:27.769Z and at or before 2026-11-29T19:00:00.000Z, is 50.0% or higher.
- "No, <50.0%": Wins if the Federal Chancellery's official turnout figure for Switzerland's federal vote of November 29, 2026, published strictly after 2026-11-24T09:06:27.769Z and at or before 2026-11-29T19:00:00.000Z, is below 50.0%.`;

const DESTATIS_Q =
  "Will Destatis's preliminary German CPI (VPI) annual rate for Nov 2026, published 2026-11-30, be 2.8% or higher?";

const VOX_Q = "Will Vox win ≥60 of 350 Congress seats in Spain's Nov 29, 2026 general election, per Interior Ministry provisional results?";
const VOX_C = `Resolution criteria:
- "Yes, ≥60 seats": Wins if Vox is credited with 60 or more seats in the Congress of Deputies in the Spanish Interior Ministry's provisional results for the November 29, 2026 general election.
- "No, <60 seats": Wins if Vox is credited with fewer than 60 seats.`;

const BLS_Q = "Will the BLS Employment Situation for Nov 2026 (Dec 4) report a first-print NFP change of +90,000 or more?";
const BLS_C = `Resolution criteria:
- "Yes, +90,000 or more": Wins if the BLS Employment Situation news release for November 2026 reports a first-print total nonfarm payroll (NFP) change of +90,000 or greater.
- "No, below +90,000": Wins if the BLS Employment Situation news release for November 2026 reports a first-print total nonfarm payroll (NFP) change of less than +90,000.`;

const MARATHON_Q = "Will the men's winner of the Valencia Marathon on Dec 6, 2026 finish in under 2:03:00?";
const MARATHON_C = `Resolution criteria:
- "Yes, under 2:03:00": Wins if the official men's winning finish time recorded at the Valencia Marathon on December 6, 2026 is strictly less than 2 hours, 3 minutes, and 0 seconds (2:03:00).
- "No, 2:03:00 or more": Wins if the official men's winning finish time is 2 hours, 3 minutes, and 0 seconds (2:03:00) or greater.`;

const FSO_Q = "Will Swiss FSO report Nov 2026 CPI YoY inflation ≥1.6% in its Dec 2 release?";

describe("anchor entities", () => {
  it("keeps only distinctive words as entities", () => {
    const fso = extractAnchors(FSO_Q);
    expect(fso.entities).toContain("cpi");
    expect(fso.entities).toContain("inflation");
    expect(fso.entities).toContain("fso");
    expect(fso.entities).toContain("swiss");
    for (const junk of ["report", "release", "2026", "dec", "nov", "rate", "percent", "2"]) {
      expect(fso.entities).not.toContain(junk);
    }
    const swiss = extractAnchors(SWISS_TURNOUT_Q, SWISS_TURNOUT_C);
    for (const junk of ["500", "2026", "yes", "resolution", "criteria", "corrected", "nov", "least"]) {
      expect(swiss.entities).not.toContain(junk);
    }
    expect(swiss.entities).toContain("federal chancellery");
    expect(swiss.entities).toContain("turnout");
  });

  it("rejects a figure about something else, even with the right unit", () => {
    const fso = extractAnchors(FSO_Q);
    const quote = "Enterprises reported 3.3% more vacancies than a year earlier.";
    expect(isRelevant(quote, fso)).toBe(false);
    expect(relevance(quote, fso).entities).toEqual([]);
  });

  it("needs more than one common word to call a quote about the market", () => {
    const fso = extractAnchors(FSO_Q);
    // Only "Swiss" matches, and it is a single common word: a VET diploma
    // statistic is not a CPI figure.
    expect(
      isRelevant(
        "More about «38% of holders of a Federal VET Diploma go on to obtain a tertiary-level qualification within 12 years» 5 November 2026 Large enterprises grow faster than SMEs In 2024, growth among Swiss SMEs slowed.",
        fso,
      ),
    ).toBe(false);
    // The acronym names the subject, so one strong entity is enough.
    expect(
      isRelevant("In November 2026, the consumer price index (CPI) rose by 1.8% compared with the previous year.", fso),
    ).toBe(true);
    expect(fso.strong).toContain("cpi");
    expect(fso.strong).toContain("fso");
    expect(fso.strong).not.toContain("swiss");
  });

  it("does not let two words from the same office name add up", () => {
    const fso = extractAnchors(
      FSO_Q,
      `"Yes, ≥1.6%": Wins if the Swiss Federal Statistical Office's (FSO) November 2026 CPI YoY figure is 1.6% or higher.`,
    );
    expect(fso.components).toContain("swiss");
    expect(fso.components).toContain("federal");
    // "Swiss" plus "Federal" are both just pieces of the office name.
    expect(
      isRelevant(
        "More about «38% of holders of a Federal VET Diploma go on to obtain a tertiary-level qualification within 12 years» 5 November 2026 Large enterprises grow faster than SMEs In 2024, growth among Swiss SMEs slowed.",
        fso,
      ),
    ).toBe(false);
    expect(
      isRelevant("In November 2026, the consumer price index (CPI) rose by 1.8% compared with the previous year.", fso),
    ).toBe(true);
  });

  it("reads a spelled-out percent as a percent", () => {
    expect(extractNumbers("Swiss consumer prices rose 1.4 percent in November.")).toEqual([
      { value: 1.4, unit: "%", index: 27, raw: "1.4" },
    ]);
    const fso = extractAnchors(FSO_Q);
    expect(determineSide("Swiss consumer prices rose 1.4 percent in November.", fso)?.side).toBe("NO");
    expect(determineSide("Swiss consumer prices rose 1.8 percent in November.", fso)?.side).toBe("YES");
    expect(determineSide("Swiss consumer prices rose 1.8 percent in November.", fso)?.reason).toMatch(
      /1\.8%.*1\.6% threshold/,
    );
  });

  it("matches a single-word entity only as a whole word", () => {
    const anchors = extractAnchors(
      "Will Swiss voters approve the 19 Dec 2025 amendment to the War Materiel Act in the federal vote of Nov 29, 2026?",
    );
    // "act" sits inside "Manufacturer": that is not the War Materiel Act.
    expect(
      isRelevant(
        "Meidi Medical: What Are the Top 10 Sterile Hand Towels Manufacturer in 2026? Published on November 27, 2026.",
        anchors,
      ),
    ).toBe(false);
    expect(
      isRelevant("Swiss voters will vote on the war materiel act on November 29, 2026.", anchors),
    ).toBe(true);
  });

  it("lets a long word match the start of a compound", () => {
    const anchors = extractAnchors("Will it rain across Fictional City on 30 Nov 2026?");
    expect(
      isRelevant(
        "The fictional weather desk recorded rainfall above the seasonal average for 12 days running.",
        anchors,
      ),
    ).toBe(true);
  });

  it("reads a clock time as a time of day, not a duration", () => {
    expect(extractNumbers("The report is published at 8:30 a.m. on December 4, 2026.").some((hit) => hit.unit === "s")).toBe(
      false,
    );
    expect(extractNumbers("The winner finished in 2:03:00.")).toEqual([
      { value: 7380, unit: "s", index: 23, raw: "2:03:00" },
    ]);
    expect(extractNumbers("Alvarez, SJ Headlines DND, DMW warn vs Russia jobs.").some((hit) => /\d/.test(hit.raw))).toBe(false);
    const bls = extractAnchors(BLS_Q, BLS_C);
    expect(
      determineSide(
        "The Employment Situation for November 2026 is scheduled to be published on Friday, December 4, 2026, at 8:30 a.m.",
        bls,
      ),
    ).toBeNull();
  });
});

describe("thresholds from the question and the criteria", () => {
  it("reads the YES side's threshold", () => {
    expect(extractAnchors(SWISS_TURNOUT_Q, SWISS_TURNOUT_C).threshold).toEqual({ op: ">=", value: 50, unit: "%" });
    expect(extractAnchors(DESTATIS_Q).threshold).toEqual({ op: ">=", value: 2.8, unit: "%" });
    expect(extractAnchors(VOX_Q, VOX_C).threshold).toEqual({ op: ">=", value: 60, unit: "seats" });
    expect(extractAnchors(BLS_Q, BLS_C).threshold).toEqual({ op: ">=", value: 90000, unit: "" });
    expect(extractAnchors(MARATHON_Q, MARATHON_C).threshold).toEqual({ op: "<", value: 7380, unit: "s" });
  });
});

describe("relevance filter", () => {
  it("rejects the Texas hatnote on a Swiss market", () => {
    const anchors = extractAnchors(SWISS_TURNOUT_Q, SWISS_TURNOUT_C);
    expect(isRelevant("Not to be confused with 2026 Texas Senate election.", anchors)).toBe(false);
    expect(relevance("Not to be confused with 2026 Texas Senate election.", anchors).hatnote).toBe(true);
  });

  it("passes a quote from the market's own authority", () => {
    const anchors = extractAnchors(SWISS_TURNOUT_Q, SWISS_TURNOUT_C);
    expect(
      isRelevant(
        "The Federal Chancellery reported turnout of 47.2% in the last federal vote on November 29, 2026.",
        anchors,
      ),
    ).toBe(true);
  });

  it("rejects a quote that names the entity but carries no figure, date, or outcome", () => {
    const anchors = extractAnchors(SWISS_TURNOUT_Q, SWISS_TURNOUT_C);
    expect(isRelevant("Switzerland is a country in Europe with a federal system.", anchors)).toBe(false);
  });

  it("rejects a quote about a different market", () => {
    const anchors = extractAnchors(DESTATIS_Q);
    expect(isRelevant("The Federal Chancellery reported turnout of 47.2% in the last federal vote.", anchors)).toBe(false);
  });

  it("does not treat 'headline' as the market's entity", () => {
    const anchors = extractAnchors("Will PSA report Philippine Nov 2026 headline inflation at ≥7.8% in its Dec 4, 2026 release?");
    expect(anchors.entities).not.toContain("headline");
    expect(anchors.entities).toEqual(expect.arrayContaining(["psa", "inflation"]));
  });
});

describe("side determination", () => {
  it("compares the reported figure with the threshold", () => {
    const swiss = extractAnchors(SWISS_TURNOUT_Q, SWISS_TURNOUT_C);
    expect(determineSide("The Federal Chancellery reported turnout at 47.2% in the last federal vote.", swiss)?.side).toBe("NO");
    expect(determineSide("Turnout reached 52.1%, the Federal Chancellery confirmed on November 29, 2026.", swiss)?.side).toBe("YES");
    expect(determineSide("Turnout reached 52.1%, the Federal Chancellery confirmed on November 29, 2026.", swiss)?.reason).toMatch(
      /52\.1%.*below|52\.1%.*at or above the 50% threshold/,
    );

    const destatis = extractAnchors(DESTATIS_Q);
    expect(determineSide("Destatis reported the October CPI annual rate at 2.6%.", destatis)?.side).toBe("NO");
    expect(determineSide("The November CPI annual rate came in at 2.9%.", destatis)?.side).toBe("YES");

    const vox = extractAnchors(VOX_Q, VOX_C);
    expect(determineSide("The Interior Ministry's provisional count credits Vox with 55 seats.", vox)?.side).toBe("NO");
    expect(determineSide("Vox won 63 seats, per the Interior Ministry provisional results.", vox)?.side).toBe("YES");

    const bls = extractAnchors(BLS_Q, BLS_C);
    expect(determineSide("Nonfarm payrolls rose 132,000 in November.", bls)?.side).toBe("YES");
    expect(determineSide("Nonfarm payrolls rose 45,000 in November.", bls)?.side).toBe("NO");
    // A date alone is not a payroll figure.
    expect(determineSide("The report will be released on Nov 29, 2026.", bls)).toBeNull();

    const marathon = extractAnchors(MARATHON_Q, MARATHON_C);
    expect(determineSide("The winner finished in 2:02:15.", marathon)?.side).toBe("YES");
    expect(determineSide("The winner finished in 2:04:10.", marathon)?.side).toBe("NO");
  });

  it("reads approval and rejection from the quote", () => {
    const anchors = extractAnchors(
      "Will Swiss voters approve the 19 Dec 2025 amendment to the War Materiel Act in the federal vote of Nov 29, 2026?",
    );
    expect(determineSide("Swiss voters rejected the amendment to the War Materiel Act.", anchors)?.side).toBe("NO");
    expect(determineSide("Swiss voters approved the amendment to the War Materiel Act.", anchors)?.side).toBe("YES");
    expect(determineSide("The vote takes place on November 29, 2026.", anchors)).toBeNull();
  });

  it("reads a publication as the event happening", () => {
    const anchors = extractAnchors("Will the sample city publish a figure?");
    expect(
      determineSide("On January 2, 2026 the agency published the October figure at 3.1 percent for the sample city.", anchors)
        ?.side,
    ).toBe("YES");
  });
});

describe("period check", () => {
  it("reads the month the market asks about, not its release date", () => {
    expect(extractTargetPeriod(FSO_Q)).toEqual({ month: 10, year: 2026 });
    expect(extractTargetPeriod(BLS_Q)).toEqual({ month: 10, year: 2026 });
    expect(extractTargetPeriod(DESTATIS_Q)).toEqual({ month: 10, year: 2026 });
    // "Nov 29, 2026" and "Dec 6, 2026" are dates, not reference months.
    expect(extractTargetPeriod(SWISS_TURNOUT_Q, SWISS_TURNOUT_C)).toBeNull();
    expect(extractTargetPeriod(MARATHON_Q, MARATHON_C)).toBeNull();
    // The criteria is the fallback when the question names no month-year.
    expect(
      extractTargetPeriod(
        "Will the BLS Employment Situation report a first-print NFP change of +90,000 or more?",
        BLS_C,
      ),
    ).toEqual({ month: 10, year: 2026 });
  });

  it("reads the month a quote's figure belongs to, not when it was written", () => {
    // A bare month takes its year from the publication date.
    expect(extractQuotePeriod("Consumer prices increased by 0.2% in October", "2026-10-29T00:00:00.000Z")).toEqual({
      month: 9,
      year: 2026,
    });
    // "November 6, 2026" is when the page was written; "October" is the figure.
    expect(
      extractQuotePeriod(
        "On November 6, 2026 the Bureau published the October Employment Situation.",
        "2026-11-06T00:00:00.000Z",
      ),
    ).toEqual({ month: 9, year: 2026 });
    // A month-year in the quote carries its own year.
    expect(
      extractQuotePeriod(
        "The Employment Situation for November 2026 is scheduled to be published on Friday, December 4, 2026, at 8:30 a.m.",
        "2026-11-06T00:00:00.000Z",
      ),
    ).toEqual({ month: 10, year: 2026 });
    // No month named: nothing to check.
    expect(
      extractQuotePeriod("The Federal Chancellery reported turnout of 47.2% in the last federal vote.", "2026-11-26T00:00:00.000Z"),
    ).toBeNull();
  });

  it("rejects October data for a November CPI or NFP market", () => {
    const fso = extractAnchors(FSO_Q);
    expect(periodMatches("Consumer prices increased by 0.2% in October", "2026-10-29T00:00:00.000Z", fso)).toBe(false);
    expect(
      periodMatches("Swiss consumer prices rose 1.8 percent in November.", "2026-12-02T00:00:00.000Z", fso),
    ).toBe(true);
    const bls = extractAnchors(BLS_Q, BLS_C);
    expect(
      periodMatches("Total nonfarm payroll employment rose by 165,000 in October", "2026-11-06T00:00:00.000Z", bls),
    ).toBe(false);
    expect(periodMatches("Nonfarm payrolls rose 132,000 in November.", "2026-12-04T00:00:00.000Z", bls)).toBe(true);
    const destatis = extractAnchors(DESTATIS_Q);
    expect(
      periodMatches("Destatis reported the November CPI annual rate at 2.9%.", "2026-11-30T00:00:00.000Z", destatis),
    ).toBe(true);
  });

  it("does not apply the check without a threshold or a target month", () => {
    // A November release is a YES for "released by Dec 2026", not a
    // wrong-period quote: deadline markets have no threshold, so the
    // check never rejects them.
    const go = extractAnchors("Will Go 1.27.5 be released by Dec 2026?");
    expect(go.threshold).toBeNull();
    expect(periodMatches("Go 1.27.5 was released in November.", "2026-11-20T00:00:00.000Z", go)).toBe(true);
    // Turnout asks for a vote, not a month's figure.
    const swiss = extractAnchors(SWISS_TURNOUT_Q, SWISS_TURNOUT_C);
    expect(
      periodMatches("The Federal Chancellery reported turnout of 47.2% in the last federal vote.", "2026-11-26T00:00:00.000Z", swiss),
    ).toBe(true);
  });
});
