import type { FlowLevel } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FrozenStep } from "@repo/core/modules/flow/domain/flow/sub-flow.types";
import { AskedScriptsDomainService } from "@repo/core/modules/flow/domain/services/asked-scripts/asked-scripts.domain-service";
import { describe, expect, it } from "vitest";

function scriptStep({
  level,
  root,
  path,
}: {
  level: FlowLevel;
  root: string;
  path: string;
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
    secrets: [],
  };
}

describe("AskedScriptsDomainService", () => {
  const rule = new AskedScriptsDomainService();

  it("asks once about each project or organisation script, and never about a personal one or a skill", () => {
    const asked = rule.scriptsOf([
      scriptStep({ level: "project", root: "/repo", path: "scripts/check.sh" }),
      {
        kind: "skill",
        mcp: [],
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
