import { Inject, Injectable } from "@nestjs/common";
import {
  SERVER_API_PORT,
  type ServerApiPort,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { keyOf } from "@repo/core/modules/server/domain/server/server-call.types";
import type {
  ServerGlance,
  StartServerUpdateRefusal,
} from "@repo/core/modules/server/domain/server/server-update.types";
import { ServerSessionEndedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  type Refusals,
  ServerAnswerDomainService,
} from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import { ServerCallsService } from "@repo/core/modules/server/services/server-calls/server-calls.service";
import { ServerConnectionsService } from "@repo/core/modules/server/services/server-connections/server-connections.service";
import { SERVER_UPDATE_FEATURE } from "@repo/server-contract/protocol";

export interface UpdateOfServer {
  orgId: string;
  version: string;
  refusals: Refusals<null, StartServerUpdateRefusal>;
}

@Injectable()
export class ServerUpdatesService {
  public constructor(
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    private readonly registry: ServerConnectionsService,
    private readonly calls: ServerCallsService,
    private readonly answers: ServerAnswerDomainService,
  ) {}

  public async glance(orgId: string): Promise<ServerGlance | null> {
    const state = await this.registry.get(orgId);
    if (state === null) {
      return null;
    }
    const answer = await this.api.compatibility(state.session.origin);
    if (!answer.ok) {
      return { version: null, isIncompatible: false, status: "unread" };
    }
    const { release: version, features } = answer.value;
    const isIncompatible = this.calls.judge(answer.value) !== null;
    if (!features.includes(SERVER_UPDATE_FEATURE)) {
      return { version, isIncompatible, status: "not-offered" };
    }
    const read = await this.api.updates.read(keyOf(state.session));
    return {
      version,
      isIncompatible,
      status: read.ok ? read.value : "unread",
    };
  }

  public async start({
    orgId,
    version,
    refusals,
  }: UpdateOfServer): Promise<void> {
    const state = await this.registry.get(orgId);
    if (state === null) {
      throw new ServerSessionEndedException("No session is kept");
    }
    const answer = await this.api.updates.start(keyOf(state.session), version);
    if (!answer.ok && answer.failure === "unauthorized") {
      await this.calls.check(orgId);
      throw new ServerSessionEndedException("The server ended the session");
    }
    this.answers.answered(answer, refusals);
  }
}
