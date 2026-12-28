import type { LinkAggregate } from "~/accounts/domain/link/link.aggregate";

export const RESET_LINK_REPOSITORY = Symbol("RESET_LINK_REPOSITORY");

export interface ResetLinkRepositoryPort {
  replace(link: LinkAggregate): Promise<boolean>;
}
