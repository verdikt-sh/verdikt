import { Inject, Injectable } from "@nestjs/common";
import { RulePatternDomainService } from "@repo/core/modules/device-storage/domain/services/rule-pattern/rule-pattern.domain-service";
import { SendingService } from "@repo/core/modules/device-storage/services/sending/sending.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";

export interface SendsDocumentsInput {
  orgId: string | null;
  paths: readonly string[];
}

export type DocumentsSent = "all" | "some" | "none";

@Injectable()
export class DocumentSendingService {
  public constructor(
    @Inject(SendingService)
    private readonly sending: Pick<SendingService, "answer">,
    @Inject(StorageChoicesService)
    private readonly choices: Pick<StorageChoicesService, "neverSentTo">,
    private readonly patterns: RulePatternDomainService,
  ) {}

  public async sent({
    orgId,
    paths,
  }: SendsDocumentsInput): Promise<ReadonlySet<string>> {
    const never = await this.neverSent(orgId);
    if (never === null) {
      return new Set();
    }
    const matchers = never.map((pattern) => this.patterns.matcherOf(pattern));
    return new Set(
      paths.filter((path) => !matchers.some((matches) => matches(path))),
    );
  }

  public async which(orgId: string | null): Promise<DocumentsSent> {
    const never = await this.neverSent(orgId);
    if (never === null) {
      return "none";
    }
    return never.length === 0 ? "all" : "some";
  }

  private async neverSent(
    orgId: string | null,
  ): Promise<readonly string[] | null> {
    const { sends, rule } = await this.sending.answer(orgId, "documents");
    if (!sends) {
      return null;
    }
    return rule === "required" ? [] : this.choices.neverSentTo(orgId);
  }
}
