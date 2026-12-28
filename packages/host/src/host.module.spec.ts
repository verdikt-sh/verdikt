import type { INestApplicationContext } from "@nestjs/common";
import { ModulesContainer, NestFactory } from "@nestjs/core";
import {
  DEFAULT_LOAD_TIMINGS,
  LOAD_TIMINGS,
} from "@repo/core/modules/load/load.config";
import { reportMessageHandlers } from "@repo/core/test-utils/message-handlers";
import { HostModule } from "@repo/host/host.module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const FAKE_ADAPTER = /^(Fake|InMemory)\w+Adapter$/;
const CHOSEN_BY_THE_HOST = new Set(["PinoLoggerAdapter"]);
const REACHES_NOTHING_OUTSIDE = new Set(["CronerScheduleAdapter"]);
const SILENT_KEYCHAIN = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

function builtAdapters(app: INestApplicationContext): string[] {
  const seen = new Set<object>();
  const adapters = new Set<string>();
  const visit = (value: unknown): void => {
    if (typeof value !== "object" || value === null || seen.has(value)) return;
    seen.add(value);
    if (value instanceof Map) {
      for (const entry of value.values()) visit(entry);
      return;
    }
    const name: string = value.constructor.name;
    if (name.endsWith("Adapter")) adapters.add(name);
    if (!/(Adapter|Service)$/.test(name)) return;
    for (const field of Object.values(value)) visit(field);
  };
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.providers.values()) visit(wrapper.instance);
  }
  return [...adapters].toSorted();
}

describe("HostModule", () => {
  let app: INestApplicationContext;

  beforeEach(async () => {
    app = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "9.9.9", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: SILENT_KEYCHAIN,
        testServerFile: null,
      }),
      { logger: false },
    );
  });

  afterEach(async () => {
    await app.close();
  });

  it("registers a handler for every message its core modules declare", async () => {
    const report = await reportMessageHandlers(app);

    expect(report.checked).toEqual(
      expect.arrayContaining([
        "GetHostInfoQuery",
        "OpenTerminalCommand",
        "ResizeTerminalCommand",
        "AttachTerminalCommand",
        "CloseTerminalCommand",
        "ListTasksQuery",
        "ListArchivedQuery",
        "MoveTaskCommand",
        "MoveTaskToOrganisationCommand",
        "MoveTaskToPersonalCommand",
        "HasMemberCommentsQuery",
        "CreateTaskCommand",
        "AddSessionCommand",
        "RenameTaskCommand",
        "TurnTaskCommand",
        "ViewSessionCommand",
        "RenameSessionCommand",
        "GetAgentInstructionQuery",
        "GetSessionScreenQuery",
        "ListReposQuery",
        "AddRepoCommand",
        "GetPreferencesQuery",
        "SetPreferenceCommand",
        "ListOpenInQuery",
        "SaveOpenInCommand",
        "OpenTaskCommand",
        "OpenFileCommand",
        "FindAgentQuery",
        "GetServerQuery",
        "ConnectServerCommand",
        "GetScriptRunQuery",
        "RunScriptCommand",
        "TrustScriptCommand",
        "DeclineScriptCommand",
        "ListTrustedReposQuery",
        "RevokeTrustCommand",
        "ListDocumentsQuery",
        "ReadDocumentQuery",
        "ReadWorktreeFileQuery",
        "CheckPathsQuery",
        "ListWorktreeFilesQuery",
        "OpenFileCommand",
        "ListSkillsQuery",
        "ListFlowsQuery",
        "GetFlowRunQuery",
        "NextStepCommand",
        "CreateCommentThreadCommand",
        "ReplyToCommentThreadCommand",
        "ListCommentThreadsQuery",
        "GetCommentAuthorQuery",
        "EditCommentCommand",
        "DeleteCommentCommand",
        "ResolveCommentThreadCommand",
        "ReopenCommentThreadCommand",
        "CountOpenCommentThreadsQuery",
        "ArchiveTaskCommand",
        "AwaitArchiveQuery",
        "ListUncommittedQuery",
        "ArchiveSessionCommand",
        "RestoreTaskCommand",
        "RestoreSessionCommand",
        "GetRestoreRunQuery",
        "AwaitRestoreQuery",
        "GetWorktreePresenceQuery",
        "RestoreWorktreeCommand",
        "GetBoardQuery",
        "GetMemberTaskQuery",
      ]),
    );
    expect(report.missing).toEqual([]);
    expect(report.misplaced).toEqual([]);
  });

  it("builds only fake adapters when VERDIKT_HOST_ADAPTERS is fake", () => {
    const adapters = builtAdapters(app);

    expect(adapters).toEqual(
      expect.arrayContaining([
        "FakePtyAdapter",
        "FakePtyRuntimeAdapter",
        "FakeProcessAdapter",
        "InMemoryDatabaseDialectAdapter",
        "FakeDetectedAppsAdapter",
        "FakeLauncherAdapter",
        "InMemoryOpenInDiskAdapter",
        "FakeClaudeCodeAdapter",
        "FakeClaudeAccountAdapter",
        "FakeAccountProviderAdapter",
        "InMemoryAccountFolderAdapter",
        "FakeCodexAdapter",
        "InMemorySecretStoreAdapter",
        "FakeServerApiAdapter",
        "FakeDeviceNameAdapter",
        "FakeGitAdapter",
        "FakeFolderPickerAdapter",
        "FakeHookReceiverAdapter",
        "FakeAgentPluginAdapter",
        "InMemoryFrictionLogAdapter",
        "InMemoryWorktreeDiskAdapter",
        "InMemoryScriptDiskAdapter",
        "InMemorySkillDiskAdapter",
        "FakeFlowDiskAdapter",
        "InMemoryMemberDocumentCopiesAdapter",
        "FakeLauncherAdapter",
        "FakeFileWatcherAdapter",
        "FakeWorktreeFilesAdapter",
        "FakeAccountNameAdapter",
      ]),
    );
    expect(
      adapters.filter(
        (name) =>
          !FAKE_ADAPTER.test(name) &&
          !CHOSEN_BY_THE_HOST.has(name) &&
          !REACHES_NOTHING_OUTSIDE.has(name),
      ),
    ).toEqual([]);
  });

  it("serves the board from the fake team catalog when VERDIKT_FAKE_TEAM is set, and from the mirror otherwise", async () => {
    const fakeTeam = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: {
          VERDIKT_APP_VERSION: "9.9.9",
          VERDIKT_HOST_ADAPTERS: "fake",
          VERDIKT_FAKE_TEAM: "5000",
        },
        run: null,
        cipher: SILENT_KEYCHAIN,
        testServerFile: null,
      }),
      { logger: false },
    );

    try {
      expect(builtAdapters(app)).not.toContain("InMemoryBoardCatalogAdapter");
      expect(builtAdapters(fakeTeam)).toContain("InMemoryBoardCatalogAdapter");
    } finally {
      await fakeTeam.close();
    }
  });

  it("samples the load at the pace VERDIKT_TEST_LOAD names, and at the default pace without it", async () => {
    const paced = await NestFactory.createApplicationContext(
      HostModule.forRoot({
        env: { VERDIKT_APP_VERSION: "9.9.9", VERDIKT_HOST_ADAPTERS: "fake" },
        run: null,
        cipher: SILENT_KEYCHAIN,
        testServerFile: null,
        testLoad: '{"sampleMs":500,"flushMs":2000}',
      }),
      { logger: false },
    );

    try {
      expect(app.get(LOAD_TIMINGS)).toEqual(DEFAULT_LOAD_TIMINGS);
      expect(paced.get(LOAD_TIMINGS)).toEqual({
        ...DEFAULT_LOAD_TIMINGS,
        sampleMs: 500,
        flushMs: 2000,
      });
    } finally {
      await paced.close();
    }
  });
});
