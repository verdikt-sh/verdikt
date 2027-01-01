import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { MaskedPlacesAggregate } from "@repo/core/modules/conversation-upload/domain/masked-places/masked-places.aggregate";

export const MASKED_PLACES_REPOSITORY = Symbol("MASKED_PLACES_REPOSITORY");

export interface MaskedPlacesRepositoryPort extends RepositoryPort<MaskedPlacesAggregate> {}
