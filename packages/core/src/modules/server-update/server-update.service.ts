import { Injectable } from "@nestjs/common";
import { ReleaseVersionVO } from "@repo/core/libs/value-objects/release-version.vo";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  PreferenceService,
  type PreferenceValues,
} from "@repo/core/modules/preference/preference.service";
import { ReleaseService } from "@repo/core/modules/release/release.service";
import { UPDATE_REFUSALS } from "@repo/core/modules/server-update/domain/server-update/server-update.exceptions";
import type {
  OfferedServerRelease,
  OrganisationServerUpdate,
  ServerUpdateProgress,
} from "@repo/core/modules/server-update/domain/server-update/server-update.types";
import { UpdatePhaseDomainService } from "@repo/core/modules/server-update/domain/services/update-phase/update-phase.domain-service";
import { appFloorOfThisApp } from "@repo/core/modules/server-update/server-update.config";
import {
  ServerNotAllowedException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  type ServerConnection,
  ServerService,
  type ServerUpdateStatus,
} from "@repo/core/modules/server/server.service";

const UNVERSIONED = "0.0.0";

type StartedUpdate = PreferenceValues["serverUpdates"][string];

function isAbove(one: string, other: string): boolean {
  const left = ReleaseVersionVO.parse(one);
  const right = ReleaseVersionVO.parse(other);
  return left !== null && right !== null && left.isAbove(right);
}

@Injectable()
export class ServerUpdateService {
  #writing: Promise<unknown> = Promise.resolve();

  public constructor(
    private readonly server: ServerService,
    private readonly releases: ReleaseService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly config: CoreConfigService,
    private readonly phases: UpdatePhaseDomainService,
  ) {}

  public async list(): Promise<OrganisationServerUpdate[]> {
    const [connections, started] = await Promise.all([
      this.server.connections(),
      this.preferences.get("serverUpdates"),
    ]);
    return Promise.all(
      connections
        .filter(({ session }) => session.role !== "member")
        .map((connection) =>
          this.of(connection, started[connection.orgId] ?? null),
        ),
    );
  }

  public async start(orgId: string, version: string): Promise<void> {
    const from = await this.versionOf(orgId);
    if (from === null) {
      throw new ServerUnreachableException("The server did not answer");
    }
    await this.server.callUpdates({
      orgId,
      send: (updates, session) => updates.start(session, version),
      refusals: UPDATE_REFUSALS,
    });
    const startedAt = this.clock.now().toISOString();
    await this.keep(orgId, { from, to: version, startedAt });
  }

  public acknowledge(orgId: string): Promise<void> {
    return this.keep(orgId, null);
  }

  private async of(
    connection: ServerConnection,
    started: StartedUpdate | null,
  ): Promise<OrganisationServerUpdate> {
    const { orgId, session } = connection;
    if (started !== null) {
      await this.check(orgId);
    }
    const version = await this.versionOf(orgId);
    const release =
      version === null || version === UNVERSIONED
        ? null
        : await this.releases.stableAbove(version);
    const status =
      release === null && started === null ? null : await this.statusOf(orgId);
    return {
      orgId,
      organisation: session.organisation,
      version,
      way: status?.way ?? "none",
      offered:
        release === null
          ? null
          : {
              ...release,
              outdatedDevices: this.outdatedDevices(release.version, status),
            },
      progress:
        started === null
          ? this.startedElsewhere(version, status)
          : await this.progressOf(orgId, { started, version, status }),
    };
  }

  private async progressOf(
    orgId: string,
    {
      started,
      version,
      status,
    }: {
      started: StartedUpdate;
      version: string | null;
      status: ServerUpdateStatus | null;
    },
  ): Promise<ServerUpdateProgress> {
    const connection = await this.server.connection(orgId);
    return this.phases.of({
      from: started.from,
      to: started.to,
      elapsedMs:
        this.clock.now().getTime() - new Date(started.startedAt).getTime(),
      version,
      status,
      isIncompatible: (connection?.incompatibility ?? null) !== null,
    });
  }

  private startedElsewhere(
    version: string | null,
    status: ServerUpdateStatus | null,
  ): ServerUpdateProgress | null {
    const run = status?.run ?? null;
    return version !== null && run?.state === "updating"
      ? { from: version, to: run.version, phase: "updating", failure: null }
      : null;
  }

  private outdatedDevices(
    target: OfferedServerRelease["version"],
    status: ServerUpdateStatus | null,
  ): number | null {
    if (status === null || isAbove(target, this.config.getAppVersion())) {
      return null;
    }
    const floor = appFloorOfThisApp();
    return status.appVersions
      .filter(({ version }) => version !== null && isAbove(floor, version))
      .reduce((sum, { devices }) => sum + devices, 0);
  }

  private async versionOf(orgId: string): Promise<string | null> {
    if (this.server.releaseOf(orgId) === null) {
      await this.check(orgId);
    }
    return this.server.releaseOf(orgId);
  }

  private async check(orgId: string): Promise<void> {
    try {
      await this.server.check(orgId);
    } catch {
      return;
    }
  }

  private async statusOf(orgId: string): Promise<ServerUpdateStatus | null> {
    try {
      return await this.server.callUpdates({
        orgId,
        send: (updates, session) => updates.read(session),
        refusals: {
          forbidden: () =>
            new ServerNotAllowedException("The server no longer allows this"),
        },
      });
    } catch {
      return null;
    }
  }

  private keep(orgId: string, started: StartedUpdate | null): Promise<void> {
    const before = this.#writing;
    const written = this.keepAfter(before, { orgId, started });
    this.#writing = written.catch(() => undefined);
    return written;
  }

  private async keepAfter(
    before: Promise<unknown>,
    { orgId, started }: { orgId: string; started: StartedUpdate | null },
  ): Promise<void> {
    await before;
    const { [orgId]: _replaced, ...others } =
      await this.preferences.get("serverUpdates");
    await this.preferences.set(
      "serverUpdates",
      started === null ? others : { ...others, [orgId]: started },
    );
  }
}
