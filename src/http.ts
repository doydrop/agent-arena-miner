/**
 * The User-Agent every direct HTTP call sends.
 * The official guide says some default clients (such as Python urllib) are
 * blocked without one, so the researcher, the market-list fetch, and the
 * feedback POST all send this. The Delphi SDK gets it through extraHeaders
 * in src/delphi/client.ts.
 */
export const USER_AGENT = "evidence-miner/1.0";

export function userAgentHeaders(): Record<string, string> {
  return { "user-agent": USER_AGENT };
}

export function publicFetchHeaders(): Record<string, string> {
  return {
    ...userAgentHeaders(),
    accept: "text/html,application/json,text/plain,*/*",
  };
}
