import { CqrsModule, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import {
  PREFERENCE_DB,
  type PreferenceDb,
} from "@repo/core/modules/preference/database/preference.tables";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { GetPreferencesQuery } from "@repo/core/modules/preference/queries/get-preferences/get-preferences.query";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO = "0190a3c2-7b1e-7c00-8000-0000000000aa";

describe("GetPreferencesQueryHandler", () => {
  let module: TestingModule;

  beforeEach(async () => {
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      imports: [CqrsModule.forRoot(), CorePreferenceModule],
    }));
    await module.init();
  });

  afterEach(async () => {
    await module.close();
  });

  it("answers the defaults while the user changed nothing", async () => {
    await expect(
      module.get(QueryBus).execute(new GetPreferencesQuery()),
    ).resolves.toEqual({
      theme: "system",
      lightTheme: "light",
      darkTheme: "dark",
      firstLaunch: "pending",
      lastRepo: null,
      model: "opus",
      effort: "high",
      permissionMode: "own",
      fastMode: false,
      agent: null,
      agentChoices: {},
      defaultAgent: null,
      notifyReplyFinished: true,
      notifyNeedsYou: true,
      notifyFlows: true,
      notifyComments: true,
      notifyStorage: true,
      notificationSound: true,
      reportWriter: "agent",
      reportPostsWithGh: true,
      reportAttachesActions: true,
      currentOrganisation: null,
      shortcuts: {},
    });
  });

  it("answers what the user chose: the theme, a first launch that is done, the last repo, the model, the effort, the permission mode and the fast mode", async () => {
    const preferences = module.get(PreferenceService);
    await preferences.set("theme", "light");
    await preferences.set("lightTheme", "paper");
    await preferences.set("darkTheme", "nord");
    await preferences.set("firstLaunch", "done");
    await preferences.set("lastRepo", REPO);
    await preferences.set("model", "sonnet");
    await preferences.set("effort", "max");
    await preferences.set("permissionMode", "full-access");
    await preferences.set("fastMode", true);
    await preferences.set("notifyReplyFinished", false);
    await preferences.set("notifyNeedsYou", false);
    await preferences.set("notifyFlows", false);
    await preferences.set("notifyComments", false);
    await preferences.set("notifyStorage", false);
    await preferences.set("notificationSound", false);
    await preferences.set("reportWriter", "as-is");
    await preferences.set("reportPostsWithGh", false);
    await preferences.set("reportAttachesActions", false);
    await preferences.set("shortcuts", { darwin: { find: [] } });

    await expect(
      module.get(QueryBus).execute(new GetPreferencesQuery()),
    ).resolves.toEqual({
      theme: "light",
      lightTheme: "paper",
      darkTheme: "nord",
      firstLaunch: "done",
      lastRepo: REPO,
      model: "sonnet",
      effort: "max",
      permissionMode: "full-access",
      fastMode: true,
      agent: null,
      agentChoices: {},
      defaultAgent: null,
      notifyReplyFinished: false,
      notifyNeedsYou: false,
      notifyFlows: false,
      notifyComments: false,
      notifyStorage: false,
      notificationSound: false,
      reportWriter: "as-is",
      reportPostsWithGh: false,
      reportAttachesActions: false,
      currentOrganisation: null,
      shortcuts: { darwin: { find: [] } },
    });
  });

  it("answers the default of a stored choice it cannot read, and keeps the others", async () => {
    const preferences = module.get(PreferenceService);
    await preferences.set("model", "haiku");
    await module
      .get<symbol, PreferenceDb>(PREFERENCE_DB)
      .updateTable("preference")
      .set({ value: '{"v":1,"value":"--resume"}' })
      .where("name", "=", "model")
      .execute();
    await preferences.set("permissionMode", "ask");

    await expect(
      module.get(QueryBus).execute(new GetPreferencesQuery()),
    ).resolves.toMatchObject({ model: "opus", permissionMode: "ask" });
  });
});
