import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Provider, Type } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import {
  AccountFolderService,
  type AccountFolderLayout,
} from "@repo/core/modules/account-folder/account-folder.service";
import { ACCOUNT_FOLDER_PORT } from "@repo/core/modules/account-folder/adapters/account-folder/account-folder.port";
import { NodeAccountFolderAdapter } from "@repo/core/modules/account-folder/adapters/account-folder/node-account-folder.adapter";
import { ACCOUNT_FOLDER_LAYOUT } from "@repo/core/modules/account-folder/domain/account-folder.catalog";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";

export interface SignsIn {
  email: string;
  code: string;
}

export interface AccountDisk<Service> {
  base: string;
  home: string;
  service: Service;
  close(): Promise<void>;
}

export interface AgentOnDisk {
  home: string;
  root: string;
  executable: string;
  processes: ProcessService;
  shell: ShellEnvironmentService;
}

export interface AgentDisk<Service> {
  service: Type<Service>;
  layout: AccountFolderLayout;
  script: string;
  ownFolders: string[];
  providers: (disk: AgentOnDisk) => Provider[];
}

export interface ShellAtHome {
  home: string;
  logging: LoggingService;
}

export function shellEnvironmentAt({
  home,
  logging,
}: ShellAtHome): ShellEnvironmentService {
  const shell = new FakeShellEnvironmentAdapter();
  shell.launchEnv = { PATH: "/usr/bin", HOME: home };
  return new ShellEnvironmentService(
    shell,
    new CoreConfigService({ VERDIKT_SHELL_ENV: "skip" }),
    logging,
  );
}

export async function accountOnDisk<Service>(
  { service, layout, script, ownFolders, providers }: AgentDisk<Service>,
  { email, code }: SignsIn,
): Promise<AccountDisk<Service>> {
  const base = await mkdtemp(join(tmpdir(), "verdikt provider "));
  const home = join(base, "home");
  const root = join(base, "app data", layout.accounts);
  for (const folder of ownFolders) {
    await mkdir(join(home, folder), { recursive: true });
  }
  const executable = join(base, layout.provider);
  await writeFile(executable, script);
  await chmod(executable, 0o755);
  const bed = await bootRealProcessService({
    launchEnv: {
      PATH: "/usr/bin:/bin",
      HOME: home,
      FAKE_EMAIL: email,
      FAKE_CODE: code,
    },
  });
  const logging = new LoggingService(new FakeLoggerAdapter());
  const shell = shellEnvironmentAt({ home, logging });
  const module = await Test.createTestingModule({
    providers: [
      service,
      AccountFolderService,
      ...providers({ home, root, executable, processes: bed.service, shell }),
      {
        provide: ACCOUNT_FOLDER_PORT,
        useValue: new NodeAccountFolderAdapter({ root }),
      },
      { provide: ACCOUNT_FOLDER_LAYOUT, useValue: layout },
      { provide: ShellEnvironmentService, useValue: shell },
      { provide: LoggingService, useValue: logging },
    ],
  }).compile();
  return {
    base,
    home,
    service: module.get(service),
    close: async () => {
      await bed.close();
      await rm(base, { recursive: true, force: true });
    },
  };
}
