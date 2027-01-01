import { Inject, Injectable } from "@nestjs/common";
import {
  SERVER_API_PORT,
  type MovedCopies,
  type ServerApiPort,
  type ServerConversationCopiesPort,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  ServerSideFile,
  ServerSideFilesPage,
} from "@repo/core/modules/server/domain/server/server-answer.types";
import type { RefusablePortCall } from "@repo/core/modules/server/domain/server/server-call.types";
import type { ServerSendingPort } from "@repo/core/modules/server/domain/server/server-sending.types";
import type { ServerStoragePort } from "@repo/core/modules/server/domain/server/server-storage.types";
import { LIST_SIDE_FILES_REFUSALS } from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import { ServerCallsService } from "@repo/core/modules/server/services/server-calls/server-calls.service";
import {
  CONVERSATION_SIDE_FILES_FEATURE,
  INSIGHTS_FEATURE,
  SEND_RULES_FEATURE,
  STORAGE_POLICIES_FEATURE,
} from "@repo/server-contract/protocol";

interface StorageCall<Value, Refusal extends string> extends RefusablePortCall<
  ServerStoragePort,
  Value,
  Refusal
> {
  needsPolicies: boolean;
}

@Injectable()
export class ServerOfferedService {
  public constructor(
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    private readonly calls: ServerCallsService,
  ) {}

  public storage<Value, Refusal extends string = never>({
    needsPolicies,
    ...call
  }: StorageCall<Value, Refusal>): Promise<Value> {
    return this.calls.callOffered(call, {
      feature: needsPolicies ? STORAGE_POLICIES_FEATURE : INSIGHTS_FEATURE,
      port: this.api.storage,
      missing: needsPolicies
        ? "The server does not offer these storage policies"
        : "The server does not offer Insights",
    });
  }

  public sending<Value, Refusal extends string = never>(
    call: RefusablePortCall<ServerSendingPort, Value, Refusal>,
  ): Promise<Value> {
    return this.calls.callOffered(call, {
      feature: SEND_RULES_FEATURE,
      port: this.api.sending,
      missing: "The server does not offer send rules",
    });
  }

  public callSides<Value, Refusal extends string = never>(
    call: RefusablePortCall<ServerConversationCopiesPort, Value, Refusal>,
  ): Promise<Value> {
    return this.calls.callOffered(call, {
      feature: CONVERSATION_SIDE_FILES_FEATURE,
      port: this.api.conversationCopies,
      missing: "The server does not keep the files beside a conversation",
    });
  }

  public async sideFiles({
    orgId,
    copyId,
  }: {
    orgId: string;
    copyId: string;
  }): Promise<ServerSideFile[] | "copy-gone"> {
    const files: ServerSideFile[] = [];
    let cursor: string | null = null;
    do {
      const after: string | null = cursor;
      const page: ServerSideFilesPage | "copy-gone" = await this.callSides<
        ServerSideFilesPage | "copy-gone",
        "copy-gone"
      >({
        orgId,
        send: (port, session) =>
          port.listSides(session, { copyId, cursor: after }),
        refusals: LIST_SIDE_FILES_REFUSALS,
      });
      if (page === "copy-gone") {
        return page;
      }
      files.push(...page.files);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return files;
  }

  public markMoved({
    orgId,
    ...marked
  }: MovedCopies & { orgId: string }): Promise<string[]> {
    return this.calls.callOffered(
      {
        orgId,
        send: (port: ServerConversationCopiesPort, session) =>
          port.markMoved(session, marked),
        refusals: {},
      },
      {
        feature: STORAGE_POLICIES_FEATURE,
        port: this.api.conversationCopies,
        missing: "The server does not tell the copies kept only on it",
      },
    );
  }
}
