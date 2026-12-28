import type { Denied } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  ForbiddenRefusal,
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  ServerUpdateRun,
  ServerUpdatesPort,
  ServerUpdateStatus,
  StartServerUpdateRefusal,
} from "@repo/core/modules/server/domain/server/server-update.types";

export class FakeServerUpdates implements ServerUpdatesPort {
  public readonly started: string[] = [];
  #run: ServerUpdateRun | null = null;

  public constructor(
    private readonly admin: (session: SessionKey) => Promise<Granted | Denied>,
  ) {}

  public async read(
    session: SessionKey,
  ): Promise<ServerAnswer<ServerUpdateStatus, ForbiddenRefusal>> {
    const granted = await this.admin(session);
    if ("failure" in granted) {
      return granted;
    }
    const { release, serverUpdate } = granted.script;
    if (serverUpdate.migrating) {
      return { ok: false, failure: "unreachable" };
    }
    return {
      ok: true,
      value: {
        version: release,
        way: serverUpdate.way,
        run: serverUpdate.run ?? this.#run,
        appVersions: serverUpdate.appVersions,
      },
    };
  }

  public async start(
    session: SessionKey,
    version: string,
  ): Promise<ServerAnswer<null, StartServerUpdateRefusal>> {
    const granted = await this.admin(session);
    if ("failure" in granted) {
      return granted;
    }
    const { way, refusal } = granted.script.serverUpdate;
    const reason = refusal ?? (way === "none" ? "not-offered" : null);
    if (reason !== null) {
      return { ok: false, failure: "refused", reason };
    }
    this.started.push(version);
    this.#run = {
      version,
      digest: null,
      state: "updating",
      startedAt: new Date().toISOString(),
      failure: null,
    };
    return { ok: true, value: null };
  }
}
