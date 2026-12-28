import { inputIssue } from "@repo/host/command/input-issue";
import { setPreferenceInputSchema } from "@repo/sdk";
import { describe, expect, it } from "vitest";

const RAW = { message: "Not today." };

describe("what a wrong input says", () => {
  it.each([
    {
      issue: {
        code: "too_small",
        origin: "string",
        minimum: 1,
        path: ["title"],
      },
      text: "The title is empty.",
    },
    {
      issue: { code: "too_big", origin: "string", maximum: 5, path: ["title"] },
      text: "The title takes at most 5 characters.",
    },
    {
      issue: {
        code: "too_small",
        origin: "string",
        minimum: 1,
        path: ["comment", { key: "body" }],
      },
      text: "The comment is empty.",
    },
    {
      issue: {
        code: "too_small",
        origin: "number",
        minimum: 2,
        path: ["rows"],
      },
      text: "The rows must be at least 2.",
    },
    {
      issue: { code: "too_small", origin: "array", minimum: 1, path: ["tags"] },
      text: "Give at least 1 tags.",
    },
    {
      issue: { code: "invalid_type", path: ["startRef"] },
      text: "The branch is not one Verdikt can read.",
    },
    { issue: { ...RAW, path: ["odd"] }, text: "odd: Not today." },
    { issue: RAW, text: "Not today." },
  ])("reads $issue as a sentence", ({ issue, text }) => {
    expect(inputIssue(issue, {}).text).toBe(text);
  });

  it("names a setting and the values it takes", () => {
    const input = { name: "theme", value: "pink" };
    const { error } = setPreferenceInputSchema.safeParse(input);
    expect(inputIssue(error?.issues[0], input)).toEqual({
      field: "value",
      text: '"theme" takes system, light or dark.',
    });
    const mode = { name: "permissionMode", value: "nope" };
    const refused = setPreferenceInputSchema.safeParse(mode).error;
    expect(inputIssue(refused?.issues[0], mode).text).toMatch(
      /^"permissionMode" takes /u,
    );
  });
});
