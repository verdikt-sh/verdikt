import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";

export const SYNC_ORGANISATION_REPOSITORY = Symbol(
  "SYNC_ORGANISATION_REPOSITORY",
);

export interface SyncOrganisationRepositoryPort extends RepositoryPort<SyncOrganisationAggregate> {
  findAttached(): Promise<SyncOrganisationAggregate[]>;
  findAttachedTo(orgId: string): Promise<SyncOrganisationAggregate | null>;
  find(identity: WriteIdentity): Promise<SyncOrganisationAggregate | null>;
  findLeaving(): Promise<SyncOrganisationAggregate[]>;
  findOfOrganisation(orgId: string): Promise<SyncOrganisationAggregate[]>;
}
