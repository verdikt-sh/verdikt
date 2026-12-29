import type { INestApplicationContext } from "@nestjs/common";
import { FakeFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import { FLOW_DISK_PORT } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FakeGitHistoryAdapter } from "@repo/core/modules/git/adapters/git-history/fake-git-history.adapter";
import { GIT_HISTORY_PORT } from "@repo/core/modules/git/adapters/git-history/git-history.port";
import { DETECTED_APPS_PORT } from "@repo/core/modules/open-in/adapters/detected-apps/detected-apps.port";
import {
  FAKE_DETECTED_APPS,
  FakeDetectedAppsAdapter,
} from "@repo/core/modules/open-in/adapters/detected-apps/fake-detected-apps.adapter";
import {
  IN_MEMORY_TOOLS_HOME,
  InMemoryToolDiskAdapter,
} from "@repo/core/modules/tool/adapters/tool-disk/in-memory-tool-disk.adapter";
import { TOOL_DISK_PORT } from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { ToolLeftOutService } from "@repo/core/modules/tool/services/tool-left-out/tool-left-out.service";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";
import { ToolService } from "@repo/core/modules/tool/tool.service";
import {
  TRUSTED_SCRIPT_REPOSITORY,
  type TrustedScriptRepositoryPort,
} from "@repo/core/modules/trust/database/trusted-script/trusted-script.repository.port";
import {
  type FakeOpenIn,
  fakeOpenInOf,
} from "@repo/core/test-utils/open-in-testing";
import {
  bootTaskCreation,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";
import { type MockInstance, vi } from "vitest";

export { IN_MEMORY_TOOLS_HOME };

export const TOOL_BED_ROOT = "/code/platform";
export const PROJECT_TOOLS = `${TOOL_BED_ROOT}/.verdikt/tools`;
export const PERSONAL_TOOLS = `${IN_MEMORY_TOOLS_HOME}/.verdikt/tools`;

export interface ToolBed extends TaskCreationBed, FakeOpenIn {
  tools: ToolService;
  toolDisk: InMemoryToolDiskAdapter;
  flowDisk: FakeFlowDiskAdapter;
  history: FakeGitHistoryAdapter;
  repoId: string;
}

export async function bootTools(): Promise<ToolBed> {
  const toolDisk = new InMemoryToolDiskAdapter();
  const flowDisk = new FakeFlowDiskAdapter();
  const history = new FakeGitHistoryAdapter();
  const bed = await bootTaskCreation({
    imports: [CoreToolModule],
    overrides: [
      {
        provide: DETECTED_APPS_PORT,
        useValue: new FakeDetectedAppsAdapter([...FAKE_DETECTED_APPS, "zed"]),
      },
      { provide: TOOL_DISK_PORT, useValue: toolDisk },
      { provide: GIT_HISTORY_PORT, useValue: history },
      { provide: FLOW_DISK_PORT, useValue: flowDisk },
    ],
  });
  const { id } = await bed.addRepo({ root: TOOL_BED_ROOT, userName: "Ada" });
  return {
    ...bed,
    ...fakeOpenInOf(bed.module),
    tools: bed.module.get(ToolService),
    toolDisk,
    flowDisk,
    history,
    repoId: id,
  };
}

export function fakeToolDiskOf(
  app: INestApplicationContext,
): InMemoryToolDiskAdapter {
  const disk = app.get<symbol, unknown>(TOOL_DISK_PORT, { strict: false });
  if (!(disk instanceof InMemoryToolDiskAdapter)) {
    throw new TypeError("the app does not run the in-memory tool disk");
  }
  return disk;
}

export function leftOutToolsOf(
  { module }: Pick<ToolBed, "module">,
  taskId: string,
): Promise<string[]> {
  return module.get(ToolLeftOutService, { strict: false }).namesOf(taskId);
}

export function trustedTextReads({
  module,
}: Pick<ToolBed, "module">): MockInstance<
  TrustedScriptRepositoryPort["findByRoot"]
> {
  return vi.spyOn(
    module.get<symbol, TrustedScriptRepositoryPort>(TRUSTED_SCRIPT_REPOSITORY, {
      strict: false,
    }),
    "findByRoot",
  );
}
