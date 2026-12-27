import { FlowService } from "@repo/core/modules/flow/flow.service";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { ScriptTrustService } from "@repo/core/modules/script/services/script-trust/script-trust.service";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { afterEach, beforeEach, expect, it } from "vitest";

const FLOW =
  "trust-tools: true\nversion: 2\nsteps:\n  - skill: implement\n    tools: [fetch]\n";

let bed: FlowBed;

beforeEach(async () => {
  bed = await bootFlows({ imports: [CoreScriptModule] });
});

afterEach(async () => {
  await bed.module.close();
});

it("lists a personal flow the user said yes to, and asks again once it is revoked", async () => {
  bed.skillDisk.put(`${FLOW_BED_ROOT}/.claude/skills`, [
    { folder: "implement", text: "" },
  ]);
  bed.git.addRepository({
    root: FLOW_BED_ROOT,
    originHead: "origin/main",
    branches: ["main"],
    remotes: { origin: ["main"] },
    current: "main",
  });
  bed.git.commitBase({
    root: FLOW_BED_ROOT,
    commit: "abc1234def5678abc1234def5678abc1234def56",
    tree: {
      ".verdikt/tools/fetch.py": "print(1)\n",
      ".claude/skills/implement/SKILL.md": "",
    },
  });
  bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
    { name: "mine", text: FLOW },
  ]);
  const flows = bed.module.get(FlowService);
  const trusts = bed.module.get(ScriptTrustService);
  const start = {
    repoId: bed.repoId,
    prompt: "/mine",
    inputs: null,
    from: "base" as const,
    startRef: null,
    taskId: null,
    choices: {
      model: "opus",
      effort: "high" as const,
      permissionMode: "ask" as const,
      fastMode: false,
    },
  };
  const { flowTrusts } = await flows.prepare(start);
  expect(flowTrusts).toMatchObject([{ flow: "mine", reason: "personal" }]);

  await flows.trust({ ...start, questions: [], flowTrusts });

  await expect(flows.prepare(start)).resolves.toMatchObject({ flowTrusts: [] });
  await expect(trusts.trusted()).resolves.toMatchObject({
    personalFlows: ["mine"],
  });

  await trusts.revoke(null);

  await expect(trusts.trusted()).resolves.toMatchObject({ personalFlows: [] });
  await expect(flows.prepare(start)).resolves.toMatchObject({ flowTrusts });
});
