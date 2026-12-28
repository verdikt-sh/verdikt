import { BreakingChangesDomainService } from "@repo/core/modules/release/domain/services/breaking-changes/breaking-changes.domain-service";
import { describe, expect, it } from "vitest";

const NOTES = `## [0.9.0](https://github.com/acme/app/compare/v0.8.0...v0.9.0) (2026-07-01)


### ⚠ BREAKING CHANGES

* **server:** the \`POKE\` socket needs a token
  of its own ([#12](https://github.com/acme/app/issues/12))
* read [the guide](https://example.com/guide) first

### Features

* **web:** a new board ([abc1234](https://github.com/acme/app/commit/abc1234))
`;

const service = new BreakingChangesDomainService();

function between(
  releases: { version: string; notes: string | null }[],
  isWhole = true,
) {
  return service.between({
    from: "0.8.0",
    to: "0.10.0",
    history: {
      isWhole,
      releases: releases.map((release) => ({
        ...release,
        url: "https://example.com/release",
        isInstallable: true,
      })),
    },
  });
}

describe("BreakingChangesDomainService", () => {
  it("reads the breaking changes of a release as plain text, without their references", () => {
    expect(between([{ version: "0.9.0", notes: NOTES }])).toEqual({
      changes: [
        {
          version: "0.9.0",
          text: "server: the POKE socket needs a token of its own",
        },
        { version: "0.9.0", text: "read the guide first" },
      ],
      isComplete: true,
    });
  });

  it("reads every release above the running one up to the new one, the newest first", () => {
    const notes = "### BREAKING CHANGES\n\n* it breaks\n";

    expect(
      between(
        ["0.8.0", "0.9.0", "0.10.0", "0.11.0", "not-a-version"].map(
          (version) => ({ version, notes }),
        ),
      ).changes.map(({ version }) => version),
    ).toEqual(["0.10.0", "0.9.0"]);
  });

  it("finds none in the notes of a release that breaks nothing", () => {
    expect(
      between([
        {
          version: "0.9.0",
          notes: "### Features\n\n* tell of BREAKING CHANGES\n",
        },
      ]).changes,
    ).toEqual([]);
  });

  it("says when the releases read do not reach the running one", () => {
    const recent = [{ version: "0.10.0", notes: "" }];

    expect(between(recent, false).isComplete).toBe(false);
    expect(
      between([...recent, { version: "0.8.0", notes: "" }], false).isComplete,
    ).toBe(true);
  });

  it("says when a crossed release has no notes to read", () => {
    expect(between([{ version: "0.9.0", notes: null }])).toEqual({
      changes: [],
      isComplete: false,
    });
    expect(between([{ version: "0.8.0", notes: null }]).isComplete).toBe(true);
  });

  it("says when notes too long to read whole were cut", () => {
    const notes = `### Features\n${"* one\n".repeat(6_000)}\n${NOTES}`;

    expect(between([{ version: "0.9.0", notes }]).isComplete).toBe(false);
  });

  it("keeps the notes short and without control characters, and says it cut them", () => {
    const { changes, isComplete } = between([
      {
        version: "0.9.0",
        notes: `### BREAKING CHANGES\n\n${`* a\u202Eb\u0007 ${"x".repeat(900)}\n`.repeat(40)}`,
      },
    ]);

    expect(changes).toHaveLength(20);
    expect(isComplete).toBe(false);
    expect(changes[0]?.text).toHaveLength(500);
    expect(changes[0]?.text.startsWith("a b x")).toBe(true);
  });
});
