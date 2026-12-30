import type { FlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FrozenStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { AskedScriptsDomainService } from "@repo/core/modules/flow/domain/services/asked-scripts/asked-scripts.domain-service";
import { describe, expect, it } from "vitest";

function scriptStep({
  level,
  root,
  path,
  secrets = [],
}: {
  level: FlowLevel;
  root: string;
  path: string;
  secrets?: string[];
}): FrozenStep {
  return {
    kind: "script",
    notify: null,
    confirm: false,
    foreach: null,
    variantStep: null,
    id: path,
    script: { level, root, path, fingerprint: "f", content: "echo ok" },
    timeoutMs: 1000,
    transition: "goes-on",
    outputs: null,
    route: null,
    secrets,
  };
}

describe("AskedScriptsDomainService", () => {
  const rule = new AskedScriptsDomainService();

  it("names once each secret the script steps of a flow receive", () => {
    expect(
      rule.secretsOf([
        scriptStep({
          level: "project",
          root: "/r",
          path: "a.sh",
          secrets: ["API", "DB"],
        }),
        scriptStep({
          level: "personal",
          root: "/r",
          path: "b.sh",
          secrets: ["DB"],
        }),
      ]),
    ).toEqual(["API", "DB"]);
  });

  it("asks once about each project or organisation script, and never about a personal one or a skill", () => {
    const asked = rule.scriptsOf([
      scriptStep({ level: "project", root: "/repo", path: "scripts/check.sh" }),
      {
        kind: "skill",
        mcp: [],
        tools: [],
        agent: null,
        notify: null,
        confirm: false,
        foreach: null,
        variantStep: null,
        id: "review",
        skill: "review",
        args: null,
        transition: "waits",
        model: "opus",
        effort: "high",
        session: "new",
        outputs: null,
        route: null,
      },
      scriptStep({ level: "project", root: "/repo", path: "scripts/check.sh" }),
      scriptStep({
        level: "personal",
        root: "/home/flows",
        path: "scripts/check.sh",
      }),
      scriptStep({
        level: "project",
        root: "/other",
        path: "scripts/check.sh",
      }),
    ]);

    expect(asked.map(({ root, path }) => `${root}/${path}`)).toEqual([
      "/repo/scripts/check.sh",
      "/other/scripts/check.sh",
    ]);
  });

  it("asks about the servers of the user's own file, unlike the user's own scripts", () => {
    const own = {
      level: "personal",
      root: "/home/flows",
      content: "echo",
      secrets: [],
      fingerprint: "f",
    } as const;

    const asked = rule.unique(
      [{ ...own, path: "check.sh" }],
      [
        { ...own, path: "~/.verdikt/mcp.yaml#notes" },
        { ...own, path: "~/.verdikt/mcp.yaml#notes" },
      ],
    );

    expect(asked.map(({ path }) => path)).toEqual([
      "~/.verdikt/mcp.yaml#notes",
    ]);
  });

  it("asks once for each set of secrets a script receives, in any order", () => {
    const check = {
      level: "project",
      root: "/repo",
      path: "check.sh",
    } as const;
    const asked = rule.scriptsOf([
      scriptStep(check),
      scriptStep({ ...check, secrets: ["B", "A"] }),
      scriptStep({ ...check, secrets: ["A", "B"] }),
    ]);

    expect(asked.map(({ secrets }) => secrets.toSorted())).toEqual([
      [],
      ["A", "B"],
    ]);
  });

  it("asks about the scripts of a sub-flow frozen in a flow: step, the personal ones aside", () => {
    const asked = rule.scriptsOf([
      {
        kind: "flow",
        variantStep: null,
        id: "final",
        flow: {
          ref: { level: "project", repoPath: "/repo", name: "final" },
          source: { kind: "working-tree" },
          inputs: [],
          skillVersions: [],
          toolTrust: null,
          requires: [],
          steps: [
            scriptStep({
              level: "project",
              root: "/repo",
              path: "scripts/tag.sh",
            }),
            scriptStep({
              level: "personal",
              root: "/home/flows",
              path: "scripts/me.sh",
            }),
          ],
        },
        argument: null,
        transition: "goes-on",
        foreach: null,
        outputs: null,
        route: null,
        notify: null,
      },
    ]);

    expect(asked.map(({ root, path }) => `${root}/${path}`)).toEqual([
      "/repo/scripts/tag.sh",
    ]);
  });
});
