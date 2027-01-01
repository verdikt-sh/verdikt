import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import {
  DEFAULT_SCOPE,
  PERSONAL_SCOPE,
  type StorageScope,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type { DeviceStorageChoices } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { GetStorageChoicesQuery } from "@repo/core/modules/device-storage/queries/get-storage-choices/get-storage-choices.query";
import type {
  GetStorageChoicesResponseDto,
  ScopeSending,
} from "@repo/core/modules/device-storage/queries/get-storage-choices/get-storage-choices.response.dto";
import { SendingService } from "@repo/core/modules/device-storage/services/sending/sending.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { StorageMovesService } from "@repo/core/modules/device-storage/services/storage-moves/storage-moves.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { resolveSend, SEND_KINDS } from "@repo/server-contract/send-rule";

@QueryHandler(GetStorageChoicesQuery)
@Injectable()
export class GetStorageChoicesQueryHandler implements IQueryHandler<GetStorageChoicesQuery> {
  public constructor(
    private readonly choices: StorageChoicesService,
    private readonly rules: StorageChoicesDomainService,
    private readonly sending: SendingService,
    private readonly server: ServerService,
    private readonly moves: StorageMovesService,
  ) {}

  public async execute(): Promise<GetStorageChoicesResponseDto> {
    const read = await this.choices.read();
    const { defaults, personal, organisations, ...choices } =
      read ?? this.rules.initial();
    const all = { ...choices, defaults, personal, organisations };
    const connections = await this.server.connections();
    const scopes = [
      DEFAULT_SCOPE,
      ...connections.map(({ orgId }) => orgId),
      PERSONAL_SCOPE,
    ];
    return {
      isReadable: read !== null,
      choices,
      scopes: await Promise.all(
        scopes.map(async (scope) => {
          const { rules, isUnread } = this.moves.keptBy(scope);
          return {
            scope,
            chosen: this.rules.chosenIn(all, scope),
            keep: this.rules.keepIn(all, scope),
            sends: await this.sendsIn(all, scope),
            serverKeeps: rules,
            isServerKeepsUnread: isUnread,
          };
        }),
      ),
    };
  }

  private async sendsIn(
    choices: DeviceStorageChoices,
    scope: StorageScope,
  ): Promise<ScopeSending[]> {
    if (scope === DEFAULT_SCOPE) {
      return SEND_KINDS.map((kind) => ({
        kind,
        isFull: false,
        ...resolveSend({
          kind,
          isPersonal: false,
          rules: {},
          own: {},
          defaults: choices.defaults.send,
        }),
      }));
    }
    const answers = await (scope === PERSONAL_SCOPE
      ? this.sending.answers(null)
      : this.sending.shownAnswers(scope));
    return SEND_KINDS.map((kind) => ({ kind, ...answers[kind] }));
  }
}
