import { Injectable } from "@nestjs/common";
import type { KnownMember } from "@repo/core/modules/server/domain/member-directory/member-directory.types";
import type {
  OrganisationHolder,
  ServerSession,
} from "@repo/core/modules/server/domain/server/server.types";

interface OtherHolderInput {
  memberId: string;
  openBy: string | null;
  recorded: readonly string[];
}

interface DescribedHolderInput {
  orgId: string;
  holder: string;
  known: KnownMember | null;
  open: Pick<ServerSession, "memberId" | "organisation" | "email"> | null;
  signingIn: Pick<ServerSession, "organisation">;
}

@Injectable()
export class HolderDomainService {
  public otherHolder({
    memberId,
    openBy,
    recorded,
  }: OtherHolderInput): string | null {
    const holders = new Set([
      ...(openBy === null ? [] : [openBy]),
      ...recorded,
    ]);
    const [holder] = holders;
    if (holder === undefined || holders.has(memberId)) {
      return null;
    }
    return holder;
  }

  public described({
    orgId,
    holder,
    known,
    open,
    signingIn,
  }: DescribedHolderInput): OrganisationHolder {
    return {
      orgId,
      organisation: open?.organisation ?? signingIn.organisation,
      name: known?.name ?? null,
      email: known?.email ?? (open?.memberId === holder ? open.email : null),
    };
  }
}
