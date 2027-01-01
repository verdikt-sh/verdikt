import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { SendingStateAggregate } from "@repo/core/modules/device-storage/domain/sending-state/sending-state.aggregate";

export const SENDING_STATE_REPOSITORY = Symbol("SENDING_STATE_REPOSITORY");

export interface SendingStateRepositoryPort extends RepositoryPort<SendingStateAggregate> {}
