import { writeFile } from "node:fs/promises";

import type { DynamicModule, Type } from "@nestjs/common";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { FakeServerApiAdapter } from "@repo/core/modules/server/adapters/server-api/fake-server-api.adapter";
import type { FakeServerScriptInput } from "@repo/core/modules/server/adapters/server-api/fake-server-api.schema";
import { SERVER_API_PORT } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import { MoveTaskToOrganisationCommand } from "@repo/core/modules/sync/commands/move-task-to-organisation/move-task-to-organisation.command";
import { MoveTaskToPersonalCommand } from "@repo/core/modules/sync/commands/move-task-to-personal/move-task-to-personal.command";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { SyncLeaveService } from "@repo/core/modules/sync/services/sync-leave/sync-leave.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { withoutComputerName } from "@repo/core/test-utils/server-testing";
import { writtenIn } from "@repo/core/test-utils/sync-testing";

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

export const MARIE = "marie@northwind.dev";
export const SAM = "sam@northwind.dev";

export const NORTHWIND_ID = "0193f5a0-7c1e-7a00-8000-000000000001";

export interface ConnectedMac {
  bed: DocumentBed;
  identity: WriteIdentity;
}

export class MacsOnOneServer {
  readonly #macs: ConnectedMac[] = [];
  readonly #api: FakeServerApiAdapter;

  public constructor(
    private readonly scriptFile: string,
    private readonly imports: readonly (DynamicModule | Type)[] = [],
  ) {
    this.#api = new FakeServerApiAdapter(scriptFile);
  }

  public answers(
    answers: "ok" | "unreachable",
    {
      role = "owner",
      features = ["labels", "costs"],
      sending,
    }: {
      role?: "owner" | "member";
      features?: string[];
      sending?: FakeServerScriptInput["sending"];
    } = {},
  ): Promise<void> {
    return writeFile(
      this.scriptFile,
      JSON.stringify({
        answers,
        organisation: "Northwind",
        organisationId: NORTHWIND_ID,
        release: "0.1.0",
        protocol: 1,
        features,
        sending,
        appFloor: { protocol: 1, release: "0.1.0" },
        accounts: [
          { email: MARIE, password: "pw", role },
          { email: SAM, password: "pw", role: "member" },
        ],
      }),
    );
  }

  public async open({
    email = MARIE,
    index = 1,
  }: { email?: string; index?: number } = {}): Promise<ConnectedMac> {
    const bed = await bootDocuments({
      env: { VERDIKT_APP_VERSION: "0.1.0" },
      imports: [
        CoreSecretStoreModule.forRoot({ cipher: OPEN }),
        CoreServerModule.forRoot({ scriptFile: this.scriptFile }),
        CoreSyncModule.forRoot({ scriptFile: null }),
        ...this.imports,
      ],
      overrides: [
        ...withoutComputerName(),
        { provide: SERVER_API_PORT, useValue: this.#api },
      ],
    });
    await bed.createTask({ index, title: "Report for acme" });
    const server = bed.module.get(ServerService);
    await server.connect({
      server: "https://verdikt.northwind.dev",
      email,
      password: "pw",
    });
    const membership = await server.membership(NORTHWIND_ID);
    const identity = { orgId: NORTHWIND_ID, owner: membership?.memberId ?? "" };
    await writtenIn(bed.module, identity);
    const mac = { bed, identity };
    this.#macs.push(mac);
    await this.synced(mac);
    return mac;
  }

  public synced({ bed }: ConnectedMac): Promise<void> {
    return bed.module.get(SyncEngineService).wake(null);
  }

  public checked({ bed }: ConnectedMac): Promise<void> {
    return bed.module.get(ServerService).check(NORTHWIND_ID);
  }

  public leave({ bed }: ConnectedMac): Promise<void> {
    return bed.module
      .get(SyncLeaveService)
      .disconnect(NORTHWIND_ID, { leavesBehind: false });
  }

  public async toPersonal({ bed }: ConnectedMac, index: number): Promise<void> {
    const taskId = documentTaskId(index);
    await bed.commands.execute(
      new MoveTaskToPersonalCommand({ taskId, leavesBehind: false }),
    );
  }

  public async toOrganisation(
    { bed }: ConnectedMac,
    index: number,
  ): Promise<void> {
    const taskId = documentTaskId(index);
    await bed.commands.execute(
      new MoveTaskToOrganisationCommand({ taskId, orgId: NORTHWIND_ID }),
    );
  }

  public loseCosts(): void {
    this.#api.costs.loseAll();
  }

  public holdsNextAppend(until: Promise<void>): Promise<void> {
    const { costs } = this.#api;
    const append = costs.append.bind(costs);
    const { promise: kept, resolve } = Promise.withResolvers<void>();
    costs.append = async (...sent) => {
      costs.append = append;
      const answer = await append(...sent);
      resolve();
      await until;
      return answer;
    };
    return kept;
  }

  public async close(): Promise<void> {
    await Promise.all(this.#macs.map(({ bed }) => bed.module.close()));
  }
}
