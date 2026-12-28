import type { INestApplicationContext } from "@nestjs/common";
import { CommandBus } from "@nestjs/cqrs";
import { DETECTED_APPS_PORT } from "@repo/core/modules/open-in/adapters/detected-apps/detected-apps.port";
import {
  FAKE_DETECTED_APPS,
  FakeDetectedAppsAdapter,
} from "@repo/core/modules/open-in/adapters/detected-apps/fake-detected-apps.adapter";
import { FakeLauncherAdapter } from "@repo/core/modules/open-in/adapters/launcher/fake-launcher.adapter";
import { LAUNCHER_PORT } from "@repo/core/modules/open-in/adapters/launcher/launcher.port";
import { InMemoryOpenInDiskAdapter } from "@repo/core/modules/open-in/adapters/open-in-disk/in-memory-open-in-disk.adapter";
import { OPEN_IN_DISK_PORT } from "@repo/core/modules/open-in/adapters/open-in-disk/open-in-disk.port";
import { SaveOpenInCommand } from "@repo/core/modules/open-in/commands/save-open-in/save-open-in.command";
import {
  MACOS_CATALOG,
  OPEN_IN_CATALOG,
} from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import type {
  OpenInCatalog,
  OpenInItem,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";
import { CoreOpenInModule } from "@repo/core/modules/open-in/open-in.module";
import { CreateTaskCommand } from "@repo/core/modules/task/commands/create-task/create-task.command";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  bootTaskCreation,
  firstSessionOf,
  type TaskCreationBed,
} from "@repo/core/test-utils/task-creation-testing";

const OPEN_IN_TEST_ROOT = "/code/platform";

export interface FakeOpenIn {
  launcher: FakeLauncherAdapter;
  folders: InMemoryOpenInDiskAdapter;
}

export interface OpenInBed extends TaskCreationBed, FakeOpenIn {
  createTask: (input: { index: number; title: string }) => Promise<string>;
  worktreeOf: (taskId: string) => Promise<string>;
}

export function openInTaskId(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-${String(index).padStart(12, "0")}`;
}

export function fakeOpenInOf(app: INestApplicationContext): FakeOpenIn {
  const launcher = app.get<symbol, unknown>(LAUNCHER_PORT, { strict: false });
  const folders = app.get<symbol, unknown>(OPEN_IN_DISK_PORT, {
    strict: false,
  });
  if (
    !(launcher instanceof FakeLauncherAdapter) ||
    !(folders instanceof InMemoryOpenInDiskAdapter)
  ) {
    throw new TypeError(
      "the app does not run the fakes of the launcher and the open-in disk",
    );
  }
  return { launcher, folders };
}

export async function saveOpenInList(
  app: INestApplicationContext,
  items: OpenInItem[],
): Promise<void> {
  await app.get(CommandBus).execute(new SaveOpenInCommand({ items }));
}

export async function bootOpenIn({
  detected = FAKE_DETECTED_APPS,
  catalog = MACOS_CATALOG,
}: {
  detected?: readonly string[] | null;
  catalog?: OpenInCatalog;
} = {}): Promise<OpenInBed> {
  const bed = await bootTaskCreation({
    imports: [CoreOpenInModule],
    overrides: [
      {
        provide: DETECTED_APPS_PORT,
        useValue: new FakeDetectedAppsAdapter(detected),
      },
      { provide: OPEN_IN_CATALOG, useValue: catalog },
    ],
  });
  const repo = await bed.addRepo({
    root: OPEN_IN_TEST_ROOT,
    userName: "Ada Lovelace",
  });
  const worktrees = bed.module.get(WorktreeService, { strict: false });
  const worktreeOf = async (taskId: string): Promise<string> => {
    const place = await worktrees.placeOf(taskId);
    if (place === null) {
      throw new Error("the worktree of the task is not ready");
    }
    return place.path;
  };
  return {
    ...bed,
    ...fakeOpenInOf(bed.module),
    worktreeOf,
    createTask: async ({ index, title }) => {
      const taskId = openInTaskId(index);
      await bed.commands.execute(
        new CreateTaskCommand({
          labels: [],
          withoutTools: [],
          askToolsOf: [],
          stepsAgent: null,
          startRef: null,
          inputs: null,
          from: "base",
          orgId: null,
          id: taskId,
          prompt: title,
          repoId: repo.id,
          session: firstSessionOf(taskId),
        }),
      );
      return taskId;
    },
  };
}
