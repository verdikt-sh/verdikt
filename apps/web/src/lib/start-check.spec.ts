import type { StartCheck } from "@repo/sdk";
import { expect, it } from "vitest";

import { flowTrust, startTool, startTools } from "~/__tests__/tools";
import {
  askedAfter,
  NO_ANSWERS,
  startsWithQuestion,
  trustedBy,
} from "~/lib/start-check";

const CHECK: StartCheck = {
  flow: "fetch-videos",
  refused: null,
  missing: [],
  missingAgents: [],
  secrets: [],
  signIns: [],
  questions: [],
  tools: startTools([
    startTool({ name: "videos/fetch" }),
    startTool({ name: "stats" }),
  ]),
  flowTrusts: [flowTrust({ flow: "fetch-videos", tools: ["videos/fetch"] })],
};

it("stops a start for a flow that wants to trust its tools, even with no new tool", () => {
  expect(startsWithQuestion({ ...CHECK, tools: null })).toBe(true);
  expect(
    startsWithQuestion(
      askedAfter(
        { ...CHECK, tools: null },
        { ...NO_ANSWERS, askToolsOf: ["fetch-videos"] },
      ),
    ),
  ).toBe(false);
});

it("trusts the flow for the tools it covers, and by themselves only the other ones", () => {
  expect(trustedBy(CHECK)).toEqual({
    questions: [],
    tools: [{ name: "stats", fingerprint: "stats-one" }],
    flowTrusts: [{ flow: "fetch-videos", fingerprint: "fetch-videos-one" }],
  });
});

it("asks about each tool of a flow the user did not let trust them", () => {
  const check = askedAfter(CHECK, {
    ...NO_ANSWERS,
    askToolsOf: ["fetch-videos"],
  });
  expect(check.flowTrusts).toEqual([]);
  expect(trustedBy(check)).toEqual({
    questions: [],
    tools: [
      { name: "videos/fetch", fingerprint: "videos/fetch-one" },
      { name: "stats", fingerprint: "stats-one" },
    ],
    flowTrusts: [],
  });
});

it("keeps out the tools the user left out", () => {
  const check = askedAfter(CHECK, {
    withoutTools: ["stats"],
    askToolsOf: ["fetch-videos"],
  });
  expect(trustedBy(check).tools.map(({ name }) => name)).toEqual([
    "videos/fetch",
  ]);
});
