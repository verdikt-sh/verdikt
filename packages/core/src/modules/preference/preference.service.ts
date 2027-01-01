import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  VersionedJsonException,
  VersionedJsonFromNewerVersionException,
} from "@repo/core/libs/exceptions/exception";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  PREFERENCE_REPOSITORY,
  type PreferenceRepositoryPort,
} from "@repo/core/modules/preference/database/preference/preference.repository.port";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { PreferenceAggregate } from "@repo/core/modules/preference/domain/preference/preference.aggregate";
import {
  isDarkTheme,
  type LocalIdentity,
  type OrganisationIdentities,
  PREFERENCE_CATALOG,
  type PreferenceName,
  type PreferenceValues,
  type ThemeName,
  type WriteIdentity,
} from "@repo/core/modules/preference/domain/preference/preference.catalog";

export type {
  DarkTheme,
  Effort,
  FirstLaunch,
  LightTheme,
  LocalIdentity,
  Model,
  PermissionMode,
  PreferenceName,
  PreferenceValues,
  ReportWriter,
  ShortcutChanges,
  StoredOpenIn,
  ThemeMode,
  WriteIdentity,
} from "@repo/core/modules/preference/domain/preference/preference.catalog";

const FIRST_LAUNCH_SKIPPED: Partial<PreferenceValues> = {
  firstLaunch: "done",
};

function isUnreadable(error: unknown): boolean {
  return (
    error instanceof VersionedJsonException ||
    error instanceof VersionedJsonFromNewerVersionException
  );
}

@Injectable()
export class PreferenceService {
  private readonly logger: LoggerPort;
  private readonly imposed: Partial<PreferenceValues>;
  private minting: Promise<NonNullable<LocalIdentity>> | null = null;
  private attaching: Promise<unknown> = Promise.resolve();

  public constructor(
    @Inject(PREFERENCE_REPOSITORY)
    private readonly preferences: PreferenceRepositoryPort,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    logging: LoggingService,
    config: CoreConfigService,
  ) {
    this.logger = logging.child({ context: "preference" });
    this.imposed =
      config.getFirstLaunchMode() === "skip" ? FIRST_LAUNCH_SKIPPED : {};
  }

  public async get<Name extends PreferenceName>(
    name: Name,
  ): Promise<PreferenceValues[Name]> {
    const imposed = this.imposed[name];
    if (imposed !== undefined) {
      return imposed;
    }
    const read = await this.readable(name);
    if (read === "unreadable") {
      this.logger.error(
        "a stored preference is unreadable, its default applies",
        {
          name,
        },
      );
      return PREFERENCE_CATALOG[name].defaultValue;
    }
    return read.value;
  }

  public async readable<Name extends PreferenceName>(
    name: Name,
  ): Promise<{ value: PreferenceValues[Name] } | "unreadable"> {
    try {
      const found = await this.preferences.getById(name);
      return {
        value: found?.isNamed(name)
          ? found.value()
          : PREFERENCE_CATALOG[name].defaultValue,
      };
    } catch (error) {
      if (!isUnreadable(error)) {
        throw error;
      }
      return "unreadable";
    }
  }

  public async set<Name extends PreferenceName>(
    name: Name,
    value: PreferenceValues[Name],
  ): Promise<void> {
    const preference = PreferenceAggregate.choose({
      name,
      value,
      at: this.clock.now(),
    });
    await this.preferences.save(preference);
    this.events.publish(new PreferenceChangedEvent(name));
  }

  public async pickTheme(theme: ThemeName): Promise<void> {
    const at = this.clock.now();
    const mode = await this.get("theme");
    const worn = isDarkTheme(theme) ? "dark" : "light";
    const chosen: PreferenceAggregate[] = [
      isDarkTheme(theme)
        ? PreferenceAggregate.choose({
            name: "darkTheme",
            value: theme,
            at,
          })
        : PreferenceAggregate.choose({
            name: "lightTheme",
            value: theme,
            at,
          }),
    ];
    if (mode !== "system" && mode !== worn) {
      chosen.push(
        PreferenceAggregate.choose({ name: "theme", value: worn, at }),
      );
    }
    await this.preferences.save(chosen);
    for (const { name } of chosen) {
      this.events.publish(new PreferenceChangedEvent(name));
    }
  }

  public localIdentity(at: Date): Promise<WriteIdentity> {
    this.minting ??= this.readOrMintIdentity(at).catch((error: unknown) => {
      this.minting = null;
      throw error;
    });
    return this.minting;
  }

  public async writeIdentity(
    at: Date,
    orgId: string | null,
  ): Promise<WriteIdentity> {
    if (orgId === null) {
      return this.localIdentity(at);
    }
    const identities = await this.get("organisationIdentities");
    return identities[orgId] ?? this.localIdentity(at);
  }

  public async attachedOrganisations(): Promise<ReadonlySet<string>> {
    return new Set(Object.keys(await this.get("organisationIdentities")));
  }

  public attachOrganisation(identity: WriteIdentity): Promise<void> {
    return this.changeIdentities((identities) => ({
      ...identities,
      [identity.orgId]: identity,
    }));
  }

  public detachOrganisation(orgId: string): Promise<void> {
    return this.changeIdentities((identities) =>
      Object.fromEntries(
        Object.entries(identities).filter(([kept]) => kept !== orgId),
      ),
    );
  }

  private changeIdentities(
    change: (identities: OrganisationIdentities) => OrganisationIdentities,
  ): Promise<void> {
    const run = this.attaching.then(async () => {
      const identities = await this.get("organisationIdentities");
      return this.set("organisationIdentities", change(identities));
    });
    this.attaching = run.catch(() => undefined);
    return run;
  }

  private async readOrMintIdentity(
    at: Date,
  ): Promise<NonNullable<LocalIdentity>> {
    const known = await this.get("localIdentity");
    if (known !== null) {
      return known;
    }
    const minted = { orgId: uuidV7(at), owner: uuidV7(at) };
    await this.set("localIdentity", minted);
    return minted;
  }
}
