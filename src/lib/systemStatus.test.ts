import { describe, expect, it } from "vitest";
import { parseGitHubStatus, parseRateLimit } from "./systemStatus";

describe("parseGitHubStatus", () => {
  it("is green when GitHub says all systems are operational", () => {
    expect(parseGitHubStatus({ status: { indicator: "none", description: "All Systems Operational" }, components: [{ name: "API Requests", status: "operational" }] })).toEqual({
      state: "ok",
      summary: "All Systems Operational",
    });
  });

  it("names the parts that aren't operational, amber for minor and red for major", () => {
    const minor = parseGitHubStatus({
      status: { indicator: "minor", description: "Minor Service Outage" },
      components: [
        { name: "Actions", status: "degraded_performance" },
        { name: "Pull Requests", status: "partial_outage" },
        { name: "Git Operations", status: "operational" },
        { name: "Group", status: "major_outage", group: true },
      ],
    });
    expect(minor).toEqual({ state: "warn", summary: "Minor Service Outage", detail: "Actions: degraded · Pull Requests: partial outage" });
    expect(parseGitHubStatus({ status: { indicator: "major", description: "Major Outage" } }).state).toBe("bad");
    expect(parseGitHubStatus({ status: { indicator: "critical", description: "x" } }).state).toBe("bad");
  });

  it("is amber when a part is affected even if the overall indicator isn't set yet", () => {
    expect(parseGitHubStatus({ status: { indicator: "none", description: "All Systems Operational" }, components: [{ name: "Copilot", status: "under_maintenance" }] }).state).toBe("warn");
  });
});

describe("parseRateLimit", () => {
  const reset = 1_800_000_000;
  it("says what's left of GraphQL and REST, green with plenty", () => {
    const r = parseRateLimit({ resources: { core: { limit: 5000, remaining: 4822, reset }, graphql: { limit: 5000, remaining: 4972, reset } } });
    expect(r).toMatchObject({ state: "ok", detail: "GraphQL 4,972 of 5,000 left · REST 4,822 of 5,000 left", low: false, out: false });
    expect(r.resetsAt).toBeUndefined();
  });

  it("is amber under a tenth left, red at none, with when the scarcest resets", () => {
    const low = parseRateLimit({ resources: { core: { limit: 5000, remaining: 4000, reset }, graphql: { limit: 5000, remaining: 300, reset: reset + 60 } } });
    expect(low).toMatchObject({ state: "warn", low: true, resetsAt: new Date((reset + 60) * 1000).toISOString() });
    expect(parseRateLimit({ resources: { core: { limit: 5000, remaining: 0, reset } } })).toMatchObject({ state: "bad", out: true });
  });

  it("copes with an answer it doesn't recognize", () => {
    expect(parseRateLimit({})).toMatchObject({ state: "ok", detail: undefined });
  });
});
