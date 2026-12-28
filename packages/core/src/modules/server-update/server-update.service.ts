import { Injectable } from "@nestjs/common";
import { ReleaseVersionVO } from "@repo/core/libs/value-objects/release-version.vo";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  PreferenceService,
  type PreferenceValues,
} from "@repo/core/modules/preference/preference.service";
import { ReleaseService } from "@repo/core/modules/release/release.service";
import {
  ServerUpdateRefusedException,
  UPDATE_REFUSALS,
} from "@repo/core/modules/server-update/domain/server-update/server-update.exceptions";
import type {
  OfferedServerRelease,
  OrganisationServerUpdate,
  ServerUpdateProgress,
} from "@repo/core/modules/server-update/domain/server-update/server-update.types";
import { UpdatePhaseDomainService } from "@repo/core/modules/server-update/domain/services/update-phase/update-phase.domain-service";
import { appFloorOfThisApp } from "@repo/core/modules/server-update/server-update.config";
import {
  ServerSessionEndedException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  ServerService,
  type ServerUpdateStatus,
} from "@repo/core/modules/server/server.service";

const UNVERSIONED = "0.0.0";

type StartedUpdate = PreferenceValues["serverUpdates"][string];

type Way = OrganisationServerUpdate["way"];

interface Known {
  version: string | null;
  way: Way;
}

interface Sight extends Known {
  isAnswering: boolean;
  isIncompatible: boolean;
  status: ServerUpdateStatus | null;
}

function isAbove(one: string, other: string): boolean {
  const left = ReleaseVersionVO.parse(one);
  const right = ReleaseVersionVO.parse(other);
  return left !== null && right !== null && left.isAbove(right);
}

@Injectable()
export class ServerUpdateService {
  readonly #known = new Map<string, Known>();
  readonly #ended = new Map<string, string>();
  #writing: Promise<unknown> = Promise.resolve();

  public constructor(
    private readonly server: ServerService,
    private readonly releases: ReleaseService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    private readonly config: CoreConfigService,
    private readonly phases: UpdatePhaseDomainService,
  ) {}

  public async read(orgId: string): Promise<OrganisationServerUpdate | null> {
    const connection = await this.server.connection(orgId);
    if (connection === null || connection.session.role === "member") {
      return null;
    }
    const sight = await this.look(orgId);
    if (sight === null) {
      return null;
    }
    const { version, way, status } = sight;
    const started = await this.followed(orgId, sight);
    const progress = started === null ? null : this.progressOf(started, sight);
    if (progress?.phase === "done" || progress?.phase === "failed") {
      await this.checkOnce(orgId, progress);
    }
    const release =
      version === null || version === UNVERSIONED
        ? null
        : await this.releases.stableAbove(version);
    return {
      orgId,
      organisation: connection.session.organisation,
      version,
      way,
      offered:
        release === null
          ? null
          : {
              ...release,
              outdatedDevices: this.outdatedDevices(release.version, status),
            },
      progress,
    };
  }

  public async start(orgId: string, version: string): Promise<void> {
    const sight = await this.look(orgId);
    if (sight === null) {
      throw new ServerSessionEndedException("No session is kept");
    }
    if (!sight.isAnswering || sight.version === null) {
      throw new ServerUnreachableException("The server did not answer");
    }
    if (sight.way === "none") {
      throw new ServerUpdateRefusedException("not-offered");
    }
    const started: StartedUpdate = {
      from: sight.version,
      to: version,
      startedAt: this.clock.now().toISOString(),
    };
    this.#ended.delete(orgId);
    const before = await this.keep(orgId, () => started);
    try {
      await this.server.updates.start({
        orgId,
        version,
        refusals: UPDATE_REFUSALS,
      });
    } catch (error) {
      if (error instanceof ServerUnreachableException) {
        return;
      }
      await this.keep(orgId, (current) =>
        current?.startedAt === started.startedAt ? before : current,
      );
      throw error;
    }
  }

  public async acknowledge(orgId: string): Promise<void> {
    await this.keep(orgId, () => null);
  }

  private async look(orgId: string): Promise<Sight | null> {
    const glance = await this.server.updates.glance(orgId);
    if (glance === null) {
      this.#known.delete(orgId);
      return null;
    }
    const { isIncompatible, status } = glance;
    const known = this.#known.get(orgId) ?? null;
    const seen: Known = {
      version: glance.version ?? known?.version ?? this.server.releaseOf(orgId),
      way: this.wayOf(status, known?.way ?? "unknown"),
    };
    this.#known.set(orgId, seen);
    return {
      ...seen,
      isAnswering: glance.version !== null,
      isIncompatible,
      status: typeof status === "string" ? null : status,
    };
  }

  private wayOf(
    status: ServerUpdateStatus | "not-offered" | "unread",
    known: Way,
  ): Way {
    if (status === "not-offered") {
      return "none";
    }
    return status === "unread" ? known : status.way;
  }

  private async followed(
    orgId: string,
    { version, status }: Sight,
  ): Promise<StartedUpdate | null> {
    const { [orgId]: kept = null } =
      await this.preferences.get("serverUpdates");
    const run = status?.run ?? null;
    if (
      kept !== null ||
      version === null ||
      run?.state !== "updating" ||
      !isAbove(run.version, version)
    ) {
      return kept;
    }
    const now = this.clock.now().getTime();
    const startedAt =
      run.startedAt === null
        ? now
        : Math.min(now, new Date(run.startedAt).getTime());
    if (this.phases.isLate(now - startedAt)) {
      return null;
    }
    const seen: StartedUpdate = {
      from: version,
      to: run.version,
      startedAt: new Date(startedAt).toISOString(),
    };
    return (await this.keep(orgId, (current) => current ?? seen)) ?? seen;
  }

  private progressOf(
    { from, to, startedAt }: StartedUpdate,
    { version, status, isIncompatible }: Sight,
  ): ServerUpdateProgress {
    return this.phases.of({
      from,
      to,
      elapsedMs: this.clock.now().getTime() - new Date(startedAt).getTime(),
      version,
      status,
      isIncompatible,
    });
  }

  private async checkOnce(
    orgId: string,
    { to, phase }: ServerUpdateProgress,
  ): Promise<void> {
    const ended = `${phase} ${to}`;
    if (this.#ended.get(orgId) !== ended) {
      this.#ended.set(orgId, ended);
      await this.server.check(orgId).catch(() => undefined);
    }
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

  private keep(
    orgId: string,
    next: (current: StartedUpdate | null) => StartedUpdate | null,
  ): Promise<StartedUpdate | null> {
    const written = this.keepAfter(this.#writing, { orgId, next });
    this.#writing = written.catch(() => undefined);
    return written;
  }

  private async keepAfter(
    before: Promise<unknown>,
    {
      orgId,
      next,
    }: {
      orgId: string;
      next: (current: StartedUpdate | null) => StartedUpdate | null;
    },
  ): Promise<StartedUpdate | null> {
    await before;
    const { [orgId]: current = null, ...others } =
      await this.preferences.get("serverUpdates");
    const kept = next(current);
    await this.preferences.set(
      "serverUpdates",
      kept === null ? others : { ...others, [orgId]: kept },
    );
    return current;
  }
}
