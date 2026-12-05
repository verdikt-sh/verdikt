import { GetFlowQuery } from "@repo/core/modules/flow/queries/get-flow/get-flow.query";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import {
  PLUGIN_CLONE,
  PLUGIN_REPOSITORY,
} from "@repo/core/test-utils/organisation-plugin-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SHIP = "steps:\n  - skill: research\n";
const HOSTED_ROOT = "/code/hosted";

describe("GetFlowQuery", () => {
  let bed: FlowBed;

  beforeEach(async () => {
    bed = await bootFlows({ plugin: { namespace: "northwind" } });
  });

  afterEach(async () => {
    await bed.module.close();
  });

  async function editUrlOf(id: string): Promise<string | null | undefined> {
    return (await bed.queries.execute(new GetFlowQuery({ id })))?.editUrl;
  }

  async function hostedRepo(
    originUrl: string | null,
    originHead: string | null = null,
  ): Promise<string> {
    await bed.addRepo({
      root: HOSTED_ROOT,
      userName: "Ada",
      originUrl,
      originHead,
    });
    bed.flowDisk.put(`${HOSTED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
    ]);
    return `project:${HOSTED_ROOT}:ship`;
  }

  it("edits a project flow of a repo cloned over ssh from GitHub on its default branch", async () => {
    const id = await hostedRepo(
      "git@github.com:northwind/platform.git",
      "origin/trunk",
    );

    await expect(editUrlOf(id)).resolves.toBe(
      "https://github.com/northwind/platform/blob/trunk/.verdikt/flows/ship.yaml",
    );
  });

  it("gives no edit address to a project flow of a repo with no origin, nor to a personal flow", async () => {
    bed.flowDisk.put(`${FLOW_BED_ROOT}/.verdikt/flows`, [
      { name: "ship", text: SHIP },
    ]);
    bed.flowDisk.put(`${FAKE_HOME}/.verdikt/flows`, [
      { name: "solo", text: SHIP },
    ]);

    await expect(
      editUrlOf(`project:${FLOW_BED_ROOT}:ship`),
    ).resolves.toBeNull();
    await expect(editUrlOf("personal::solo")).resolves.toBeNull();
  });

  it("edits an organisation flow in the repository of the organisation plugin", async () => {
    bed.flowDisk.put(`${PLUGIN_CLONE}/flows`, [{ name: "review", text: SHIP }]);

    await expect(editUrlOf("organisation::northwind:review")).resolves.toBe(
      `https://github.com/${PLUGIN_REPOSITORY}/blob/HEAD/flows/review.yaml`,
    );
  });
});
