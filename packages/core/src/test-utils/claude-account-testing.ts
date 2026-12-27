import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Test } from "@nestjs/testing";
import { ACCOUNT_FOLDER_PORT } from "@repo/core/modules/claude-account/adapters/account-folder/account-folder.port";
import { NodeAccountFolderAdapter } from "@repo/core/modules/claude-account/adapters/account-folder/node-account-folder.adapter";
import { CLAUDE_ACCOUNT_PORT } from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.port";
import { NodeClaudeAccountAdapter } from "@repo/core/modules/claude-account/adapters/claude-account/node-claude-account.adapter";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { AccountFolderService } from "@repo/core/modules/claude-account/services/account-folder/account-folder.service";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/fake-shell-environment.adapter";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";

export interface ClaudeSignsIn {
  email: string;
  code: string;
}

export interface ClaudeAccountDisk {
  base: string;
  home: string;
  service: ClaudeAccountService;
  close(): Promise<void>;
}

const FAKE_CLAUDE = `#!/bin/sh
if [ "$1" = "--settings" ]; then shift 2; fi
config="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
case "$1 $2" in
  "auth login")
    "$BROWSER" "https://example.com/oauth/authorize?browser"
    printf 'visit https://example.com/oauth/authorize?manual\\n'
    read -r code
    [ "$code" = "$FAKE_CODE" ] || exit 1
    printf '%s' "$FAKE_EMAIL" > "$config/signed-in" ;;
  "auth logout") /bin/rm -f "$config/signed-in" ;;
  "auth status")
    if [ -f "$config/managed" ]; then
      printf '{"loggedIn":true,"authMethod":"api_key_helper"}'
    elif [ -f "$config/signed-in" ]; then
      printf '{"loggedIn":true,"email":"%s","subscriptionType":"max"}' "$(/bin/cat "$config/signed-in")"
    else
      printf '{"loggedIn":false}'
      exit 1
    fi ;;
esac
`;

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

export async function claudeAccountOnDisk({
  email,
  code,
}: ClaudeSignsIn): Promise<ClaudeAccountDisk> {
  const base = await mkdtemp(join(tmpdir(), "verdikt provider "));
  const home = join(base, "home");
  const root = join(base, "app data", "claude-accounts");
  await mkdir(join(home, ".claude", "projects"), { recursive: true });
  const executable = join(base, "claude");
  await writeFile(executable, FAKE_CLAUDE);
  await chmod(executable, 0o755);
  const installation = { path: executable, version: null };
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
      ClaudeAccountService,
      AccountFolderService,
      {
        provide: CLAUDE_ACCOUNT_PORT,
        useValue: new NodeClaudeAccountAdapter(bed.service, {
          signInFolder: join(root, ".sign-in"),
          timeoutMs: 10_000,
          signInTimeoutMs: 60_000,
          linkWaitMs: 1500,
        }),
      },
      {
        provide: ACCOUNT_FOLDER_PORT,
        useValue: new NodeAccountFolderAdapter({ root }),
      },
      {
        provide: ClaudeCodeService,
        useValue: {
          find: () => Promise.resolve(installation),
          required: () => Promise.resolve(installation),
        },
      },
      { provide: ShellEnvironmentService, useValue: shell },
      { provide: LoggingService, useValue: logging },
    ],
  }).compile();
  return {
    base,
    home,
    service: module.get(ClaudeAccountService),
    close: async () => {
      await bed.close();
      await rm(base, { recursive: true, force: true });
    },
  };
}
