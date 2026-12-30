import { EVERY_SPACE } from "@repo/core/libs/space/space-read";
import {
  FlowSecretService,
  FOR_EVERY_SPACE,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import { ListSecretsQuery } from "@repo/core/modules/flow/queries/list-secrets/list-secrets.query";
import {
  FakeShellEnvironmentAdapter,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  fakeToolDiskOf,
  PERSONAL_TOOLS,
} from "@repo/core/test-utils/tool-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SLACK_TOKEN = "xoxb-planted-test-token-5521";
const SHELL_TOKEN = "ghp_shell-token-from-zshrc";

describe("ListSecretsQuery", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows();
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      {
        name: "ship",
        text: "steps:\n  - run: ./notify.sh\n    secrets: [SLACK_BOT_TOKEN]\n",
      },
      {
        name: "ship-compare",
        text: "steps:\n  - run: ./notify.sh\n    secrets: [SLACK_BOT_TOKEN, SLACK_APP_TOKEN]\n",
      },
    ]);
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      {
        name: "release",
        text: "steps:\n  - run: ./release.sh\n    secrets: [GITHUB_TOKEN]\n",
      },
    ]);
    const port = bed.module.get<symbol, unknown>(SHELL_ENVIRONMENT_PORT);
    if (!(port instanceof FakeShellEnvironmentAdapter)) {
      throw new TypeError("the bed does not run the fake shell environment");
    }
    port.launchEnv = { ...port.launchEnv, GITHUB_TOKEN: SHELL_TOKEN };
  });

  afterEach(async () => {
    await bed.module.close();
  });

  it("lists the secrets of this device with the flows that name them, the shell ones apart, and never a value", async () => {
    await expect(
      bed.module.get(FlowSecretService).set({
        space: null,
        name: "SLACK_BOT_TOKEN",
        value: SLACK_TOKEN,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "set" });

    const listed = await bed.queries.execute(
      new ListSecretsQuery({ from: { space: null } }),
    );

    expect(listed).toMatchObject({
      place: "keychain",
      fileOffered: false,
      unreadable: false,
      kept: [
        {
          name: "SLACK_BOT_TOKEN",
          preview: "xoxb••••",
          flows: null,
          tools: [],
          usedBy: ["ship", "ship-compare"],
        },
      ],
      shell: [{ name: "GITHUB_TOKEN", usedBy: ["release"] }],
      flows: ["release", "ship", "ship-compare"],
    });
    expect(JSON.stringify(listed)).not.toContain(SLACK_TOKEN);
    expect(JSON.stringify(listed)).not.toContain(SHELL_TOKEN);
  });

  it("names the tools of the repos and of the user, and those that read each secret", async () => {
    const disk = fakeToolDiskOf(bed.module);
    const search = "# Search.\n# secrets: [SLACK_BOT_TOKEN]\n";
    disk.put(`${FLOW_BED_ROOT}/.verdikt/tools/videos/search.py`, search);
    disk.put(`${PERSONAL_TOOLS}/videos/search.py`, search);
    disk.put(`${PERSONAL_TOOLS}/notify.sh`, search);
    disk.put(`${PERSONAL_TOOLS}/date.sh`, "date\n");
    await bed.module.get(FlowSecretService).set({
      space: null,
      name: "SLACK_BOT_TOKEN",
      value: SLACK_TOKEN,
      flows: null,
      tools: [],
    });

    const listed = await bed.queries.execute(
      new ListSecretsQuery({ from: { space: null } }),
    );

    expect(listed.kept).toMatchObject([
      {
        usedBy: ["ship", "ship-compare"],
        usedByTools: ["notify", "videos/search"],
      },
    ]);
    expect(listed.tools).toEqual(["date", "notify", "videos/search"]);
  });

  it("forgets a deleted secret", async () => {
    await bed.module.get(FlowSecretService).set({
      space: null,
      name: "SLACK_BOT_TOKEN",
      value: SLACK_TOKEN,
      flows: ["ship"],
      tools: [],
    });

    await expect(
      bed.module
        .get(FlowSecretService)
        .forget({ space: null, name: "SLACK_BOT_TOKEN" }),
    ).resolves.toBe(true);

    const { kept } = await bed.queries.execute(
      new ListSecretsQuery({ from: { space: null } }),
    );
    expect(kept).toEqual([]);
  });

  it("lists only the secrets of the space asked, a secret of the same name in another space apart", async () => {
    const secrets = bed.module.get(FlowSecretService);
    await secrets.set({
      space: "org-acme",
      name: "SLACK_BOT_TOKEN",
      value: SLACK_TOKEN,
      flows: null,
      tools: [],
    });

    const personal = await bed.queries.execute(
      new ListSecretsQuery({ from: { space: null } }),
    );
    const acme = await bed.queries.execute(
      new ListSecretsQuery({ from: { space: "org-acme" } }),
    );

    expect(personal.kept).toEqual([]);
    expect(acme.kept).toMatchObject([{ name: "SLACK_BOT_TOKEN" }]);
  });

  it("lists the common secrets apart, and no shell one a space reads from them", async () => {
    await bed.module.get(FlowSecretService).set({
      space: FOR_EVERY_SPACE,
      name: "GITHUB_TOKEN",
      value: SLACK_TOKEN,
      flows: null,
      tools: [],
    });

    const common = await bed.queries.execute(
      new ListSecretsQuery({ from: { common: true } }),
    );
    const acme = await bed.queries.execute(
      new ListSecretsQuery({ from: { space: "org-acme" } }),
    );

    expect(common.kept).toMatchObject([
      { space: null, common: true, name: "GITHUB_TOKEN", usedBy: ["release"] },
    ]);
    expect(acme).toMatchObject({ kept: [], shell: [] });
  });

  it("lists to a task its space's secrets and the common ones its space keeps none of", async () => {
    const secrets = bed.module.get(FlowSecretService);
    secrets.spacesWith({
      shown: () => Promise.resolve(null),
      spacesOf: () => Promise.resolve(new Map([["task-1", "org-acme"]])),
    });
    for (const [space, name] of [
      ["org-acme", "SLACK_BOT_TOKEN"],
      [FOR_EVERY_SPACE, "SLACK_BOT_TOKEN"],
      [FOR_EVERY_SPACE, "GITHUB_TOKEN"],
      [null, "SLACK_APP_TOKEN"],
    ] as const) {
      await secrets.set({
        space,
        name,
        value: SLACK_TOKEN,
        flows: null,
        tools: [],
      });
    }

    const listed = await bed.queries.execute(
      new ListSecretsQuery({ from: { taskId: "task-1" } }),
    );

    expect(listed.kept).toMatchObject([
      { space: "org-acme", common: false, name: "SLACK_BOT_TOKEN" },
      {
        space: "org-acme",
        common: true,
        name: "GITHUB_TOKEN",
        usedBy: ["release"],
      },
    ]);
    expect(listed.kept).toHaveLength(2);
    expect(listed.shell).toEqual([]);
  });

  it("lists the secrets of every space, each with its own, and a shell one only when no space keeps it", async () => {
    const secrets = bed.module.get(FlowSecretService);
    for (const space of [null, "org-acme"]) {
      await secrets.set({
        space,
        name: "SLACK_BOT_TOKEN",
        value: SLACK_TOKEN,
        flows: null,
        tools: [],
      });
    }
    await secrets.set({
      space: "org-acme",
      name: "GITHUB_TOKEN",
      value: SLACK_TOKEN,
      flows: null,
      tools: [],
    });

    const every = await bed.queries.execute(
      new ListSecretsQuery({ from: EVERY_SPACE }),
    );

    expect(every.kept).toMatchObject([
      {
        space: null,
        name: "SLACK_BOT_TOKEN",
        usedBy: ["ship", "ship-compare"],
      },
      { space: "org-acme", name: "GITHUB_TOKEN", usedBy: ["release"] },
      { space: "org-acme", name: "SLACK_BOT_TOKEN" },
    ]);
    expect(every.shell).toEqual([]);
  });
});
