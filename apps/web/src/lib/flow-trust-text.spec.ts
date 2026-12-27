import type { StartFlowTrust } from "@repo/sdk";
import { expect, it } from "vitest";

import { flowTrust } from "~/__tests__/tools";
import {
  flowTrustNoteOf,
  flowTrustTitleOf,
  whyFlowAsked,
} from "~/lib/flow-trust-text";

it.each<[string, Partial<StartFlowTrust>, string]>([
  [
    "a branch",
    {},
    "Sam changed this file on sam/fetch-videos. Its trust-tools line is not on main yet.",
  ],
  [
    "a branch, by nobody known",
    { changedBy: null },
    "This file changed on sam/fetch-videos. Its trust-tools line is not on main yet.",
  ],
  [
    "a repo without a remote",
    { base: null, changedBy: null },
    "This file has a trust-tools line on sam/fetch-videos.",
  ],
  [
    "local changes",
    { reason: "local", branch: null },
    "This line is in your local changes. It is not on main yet.",
  ],
  [
    "local changes without a remote",
    { reason: "local", branch: null, base: null },
    "This line is in your local changes.",
  ],
  [
    "a personal flow",
    { reason: "personal", branch: null, base: null },
    "It is your personal flow. Verdikt asks once for each version of it.",
  ],
  [
    "tools that differ",
    { reason: "tools" },
    "This flow already trusts its tools, but some of the tools it can run here are not as they are on main.",
  ],
  [
    "tools that differ, without a remote",
    { reason: "tools", branch: null, base: null },
    "This flow already trusts its tools, but some of the tools it can run here are new, or changed since your last yes.",
  ],
  [
    "tools of main itself that differ",
    { reason: "tools", branch: "main" },
    "This flow already trusts its tools, but some of the tools it can run here are not as they are on main.",
  ],
  [
    "a branch of the remote",
    { branch: "origin/sam/fetch-videos" },
    "Sam changed this file on sam/fetch-videos. Its trust-tools line is not on main yet.",
  ],
  [
    "a base of several parts",
    { reason: "local", base: "origin/release/2" },
    "This line is in your local changes. It is not on release/2 yet.",
  ],
])("says why a flow is asked about: %s", (_case, more, sentence) => {
  expect(whyFlowAsked(flowTrust({ flow: "fetch-videos", ...more }))).toBe(
    sentence,
  );
});

it("names one flow, counts several, and says what else the yes covers", () => {
  const one = [flowTrust({ flow: "fetch-videos" })];
  const two = [...one, flowTrust({ flow: "publish" })];
  expect(flowTrustTitleOf(one, { scripts: 0, tools: 0 })).toBe(
    "Let /fetch-videos trust its tools?",
  );
  expect(flowTrustTitleOf(two, { scripts: 0, tools: 0 })).toBe(
    "Let 2 flows trust their tools?",
  );
  expect(flowTrustTitleOf(one, { scripts: 1, tools: 0 })).toBe(
    "Run 1 script and let /fetch-videos trust its tools?",
  );
  expect(flowTrustTitleOf(one, { scripts: 0, tools: 2 })).toBe(
    "Trust 2 tools and let /fetch-videos trust its tools?",
  );
  expect(flowTrustTitleOf(one, { scripts: 2, tools: 1 })).toBe(
    "Run 2 scripts, trust 1 tool and let /fetch-videos trust its tools?",
  );
});

it("says what a yes allows, and when Verdikt asks again", () => {
  const line = flowTrust({ flow: "fetch-videos" });
  const tools = flowTrust({ flow: "publish", reason: "tools" });
  expect(flowTrustNoteOf([line])).toBe(
    "Its new and changed tools then run without asking you. The next start asks again if this file or one of its tools changed.",
  );
  expect(flowTrustNoteOf([line, tools])).toBe(
    "Their new and changed tools then run without asking you. The next start asks again if one of these files or one of their tools changed.",
  );
  expect(flowTrustNoteOf([tools])).toBe(
    "Its new and changed tools then run without asking you. The next start asks again if one of its tools changed.",
  );
  expect(flowTrustNoteOf([tools, tools])).toBe(
    "Their new and changed tools then run without asking you. The next start asks again if one of their tools changed.",
  );
});
