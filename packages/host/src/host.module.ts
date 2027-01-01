import { fileURLToPath } from "node:url";

import { type DynamicModule, Module } from "@nestjs/common";
import { CqrsModule } from "@nestjs/cqrs";
import { CoreAgentAccountModule } from "@repo/core/modules/agent-account/agent-account.module";
import { CoreAgentProviderModule } from "@repo/core/modules/agent-provider/agent-provider.module";
import type { PageCachesPort } from "@repo/core/modules/app-storage/adapters/page-caches/page-caches.port";
import { CoreAppStorageModule } from "@repo/core/modules/app-storage/app-storage.module";
import { CoreArchiveModule } from "@repo/core/modules/archive/archive.module";
import { CoreAutomationModule } from "@repo/core/modules/automation/automation.module";
import { CoreClockModule } from "@repo/core/modules/clock/clock.module";
import { CoreCommandInstallModule } from "@repo/core/modules/command-install/command-install.module";
import { CoreCommandQuestionModule } from "@repo/core/modules/command-question/command-question.module";
import { CoreCommentModule } from "@repo/core/modules/comment/comment.module";
import { validateHostEnvironment } from "@repo/core/modules/config/config.config";
import { CoreConfigModule } from "@repo/core/modules/config/config.module";
import { CoreConversationDownloadModule } from "@repo/core/modules/conversation-download/conversation-download.module";
import { CoreConversationUploadModule } from "@repo/core/modules/conversation-upload/conversation-upload.module";
import { CoreCostModule } from "@repo/core/modules/cost/cost.module";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import { CoreDocumentModule } from "@repo/core/modules/document/document.module";
import { CoreExportModule } from "@repo/core/modules/export/export.module";
import { CoreFlowModule } from "@repo/core/modules/flow/flow.module";
import { CoreFrictionModule } from "@repo/core/modules/friction/friction.module";
import { CoreGitModule } from "@repo/core/modules/git/git.module";
import { CoreInsightsModule } from "@repo/core/modules/insights/insights.module";
import { CoreKeepAwakeModule } from "@repo/core/modules/keep-awake/keep-awake.module";
import type { KeepAwakeDelegate } from "@repo/core/modules/keep-awake/keep-awake.service";
import { CoreLabelModule } from "@repo/core/modules/label/label.module";
import { loadTimingsOf } from "@repo/core/modules/load/load.config";
import { CoreLoadModule } from "@repo/core/modules/load/load.module";
import { CoreLoggingModule } from "@repo/core/modules/logging/logging.module";
import { CoreNotificationModule } from "@repo/core/modules/notification/notification.module";
import type {
  NotifierDelegates,
  PresenceDelegate,
} from "@repo/core/modules/notification/notification.service";
import { CoreOpenInModule } from "@repo/core/modules/open-in/open-in.module";
import { CorePortModule } from "@repo/core/modules/port/port.module";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreProblemReportModule } from "@repo/core/modules/problem-report/problem-report.module";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { CorePtyModule } from "@repo/core/modules/pty/pty.module";
import { CoreReleaseModule } from "@repo/core/modules/release/release.module";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import type { SecretCipher } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { CoreServerUpdateModule } from "@repo/core/modules/server-update/server-update.module";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreShareableDocumentModule } from "@repo/core/modules/shareable-document/shareable-document.module";
import { CoreSkillUseModule } from "@repo/core/modules/skill-use/skill-use.module";
import { CoreSkillModule } from "@repo/core/modules/skill/skill.module";
import { CoreStorageMoveModule } from "@repo/core/modules/storage-move/storage-move.module";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { CoreSystemModule } from "@repo/core/modules/system/system.module";
import { CoreTaskActivityModule } from "@repo/core/modules/task-activity/task-activity.module";
import { CoreTaskPanelModule } from "@repo/core/modules/task-panel/task-panel.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreTeamModule } from "@repo/core/modules/team/team.module";
import { CoreTerminalModule } from "@repo/core/modules/terminal/terminal.module";
import { CoreToolModule } from "@repo/core/modules/tool/tool.module";
import { CoreTrustModule } from "@repo/core/modules/trust/trust.module";
import { CoreVariantModule } from "@repo/core/modules/variant/variant.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { HOST_SERVICE } from "@repo/host/host-protocol";
import { storageAlertWords } from "@repo/sdk/storage-alert-words";
import type { Kysely } from "kysely";

const PERCENT = new Intl.NumberFormat("en", {
  style: "percent",
  maximumFractionDigits: 0,
});

export const TEST_AGENTS_DB = Symbol("TEST_AGENTS_DB");

export type TestAgentsDb = Kysely<unknown>;

export interface HostModuleOptions {
  env: Record<string, string> | null;
  run: string | null;
  cipher: SecretCipher;
  pageCaches?: PageCachesPort;
  testServerFile: string | null;
  testSyncFile?: string | null;
  testReleasesUrl?: string | null;
  testLoad?: string | null;
  onMigrating?: () => void;
  pickFolder?: () => Promise<string | null>;
  notifier?: NotifierDelegates;
  presence?: PresenceDelegate;
  keepAwake?: KeepAwakeDelegate;
}

function pickNoFolder(): Promise<string | null> {
  return Promise.resolve(null);
}

function unknownPresence(): Promise<null> {
  return Promise.resolve(null);
}

function letSleep(): void {}

const NO_PAGE_CACHES: PageCachesPort = {
  clear: () => Promise.resolve(false),
};

const SILENT_NOTIFIER: NotifierDelegates = {
  notify: () => Promise.resolve(),
  test: () => Promise.resolve("unknown"),
  openSystemSettings: () => Promise.resolve(),
  clear: () => Promise.resolve(),
  permission: () => "unknown",
};

function watchdogArgs(): string[] {
  const here = import.meta.url;
  return here.endsWith(".mjs")
    ? ["--optimize-for-size", fileURLToPath(new URL("watchdog.mjs", here))]
    : [...process.execArgv, fileURLToPath(new URL("watchdog.ts", here))];
}

@Module({})
export class HostModule {
  public static forRoot({
    env,
    run,
    cipher,
    pageCaches,
    testServerFile,
    testSyncFile,
    testReleasesUrl,
    testLoad,
    onMigrating,
    pickFolder,
    notifier,
    presence,
    keepAwake,
  }: HostModuleOptions): DynamicModule {
    return {
      module: HostModule,
      providers: [CoreDatabaseModule.provideTables(TEST_AGENTS_DB)],
      imports: [
        CqrsModule.forRoot(),
        CoreConfigModule.forRoot({
          configOptions:
            env === null
              ? { ignoreEnvFile: true, validate: validateHostEnvironment }
              : {
                  ignoreEnvFile: true,
                  validate: validateHostEnvironment,
                  skipProcessEnv: true,
                  load: [() => env],
                },
        }),
        CoreLoggingModule.forPino({
          service: HOST_SERVICE,
          ...(run === null ? {} : { bindings: { run } }),
        }),
        CoreClockModule,
        CoreDatabaseModule.forSqlite({
          migrations: sqliteMigrations,
          ...(onMigrating === undefined ? {} : { onMigrating }),
        }),
        CoreSystemModule,
        CoreReleaseModule.forRoot({ testUrl: testReleasesUrl ?? null }),
        CoreProcessModule.forRoot({ watchdogArgs: watchdogArgs() }),
        CorePtyModule,
        CoreTerminalModule.forRoot(),
        CoreGitModule,
        CoreRepoModule.forRoot({ pickFolder: pickFolder ?? pickNoFolder }),
        CoreWorktreeModule,
        CoreTaskModule,
        CoreLabelModule,
        CoreFrictionModule,
        CoreInsightsModule,
        CoreAppStorageModule.forRoot({
          pageCaches: pageCaches ?? NO_PAGE_CACHES,
        }),
        CoreDeviceStorageModule,
        CoreServerUpdateModule,
        CoreTeamModule,
        CoreSessionModule,
        CoreCommandQuestionModule,
        CoreCommandInstallModule,
        CoreSecretStoreModule.forRoot({ cipher }),
        CoreServerModule.forRoot({ scriptFile: testServerFile }),
        CoreSyncModule.forRoot({ scriptFile: testSyncFile ?? null }),
        CoreConversationDownloadModule,
        CoreConversationUploadModule,
        CoreStorageMoveModule,
        CorePreferenceModule,
        CoreOpenInModule,
        CoreAgentProviderModule,
        CorePortModule,
        CoreTrustModule,
        CoreScriptModule,
        CoreVariantModule,
        CoreDocumentModule,
        CoreShareableDocumentModule,
        CoreSkillModule,
        CoreFlowModule,
        CoreToolModule,
        CoreTaskActivityModule,
        CoreSkillUseModule,
        CoreCostModule,
        CoreCommentModule,
        CoreAgentAccountModule,
        CoreArchiveModule,
        CoreAutomationModule,
        CoreExportModule,
        CoreProblemReportModule,
        CoreNotificationModule.forRoot({
          notifier: notifier ?? SILENT_NOTIFIER,
          presence: presence ?? unknownPresence,
          sayStorageAlert: (alert) =>
            storageAlertWords(alert, (ratio) => PERCENT.format(ratio)),
        }),
        CoreKeepAwakeModule.forRoot({ keepAwake: keepAwake ?? letSleep }),
        CoreTaskPanelModule,
        CoreLoadModule.forRoot({ timings: loadTimingsOf(testLoad ?? null) }),
      ],
    };
  }
}
