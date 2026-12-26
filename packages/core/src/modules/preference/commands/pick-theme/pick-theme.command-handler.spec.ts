import { CommandBus, CqrsModule, EventBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { PickThemeCommand } from "@repo/core/modules/preference/commands/pick-theme/pick-theme.command";
import {
  PREFERENCE_REPOSITORY,
  type PreferenceRepositoryPort,
} from "@repo/core/modules/preference/database/preference/preference.repository.port";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { sqliteMigrations } from "@repo/db/sqlite/sqlite.migrations";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("PickThemeCommandHandler", () => {
  let module: TestingModule;
  let preferences: PreferenceService;

  beforeEach(async () => {
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      migrations: sqliteMigrations,
      imports: [CqrsModule.forRoot(), CorePreferenceModule],
    }));
    await module.init();
    preferences = module.get(PreferenceService);
  });

  afterEach(async () => {
    await module.close();
  });

  const pick = (command: PickThemeCommand) =>
    module.get(CommandBus).execute(command);

  it("keeps the System mode, which wears the theme picked in its turn", async () => {
    await pick(new PickThemeCommand({ theme: "nord" }));

    await expect(preferences.get("darkTheme")).resolves.toBe("nord");
    await expect(preferences.get("theme")).resolves.toBe("system");
  });

  it("moves to the mode of the theme picked when the current one never shows it", async () => {
    await preferences.set("theme", "dark");

    await pick(new PickThemeCommand({ theme: "paper" }));

    await expect(preferences.get("lightTheme")).resolves.toBe("paper");
    await expect(preferences.get("theme")).resolves.toBe("light");
  });

  it("goes back to the default theme of the other mode", async () => {
    await preferences.set("theme", "light");
    await preferences.set("darkTheme", "nord");

    await pick(new PickThemeCommand({ theme: "dark" }));

    await expect(preferences.get("darkTheme")).resolves.toBe("dark");
    await expect(preferences.get("theme")).resolves.toBe("dark");
  });

  it("writes the theme and the mode at once, then announces both", async () => {
    await preferences.set("theme", "light");
    const save = vi.spyOn(
      module.get<PreferenceRepositoryPort>(PREFERENCE_REPOSITORY),
      "save",
    );
    const announced: unknown[] = [];
    module.get(EventBus).subscribe((event) => announced.push(event));

    await pick(new PickThemeCommand({ theme: "nord" }));

    expect(save).toHaveBeenCalledOnce();
    expect(announced).toEqual([
      new PreferenceChangedEvent("darkTheme"),
      new PreferenceChangedEvent("theme"),
    ]);
  });
});
