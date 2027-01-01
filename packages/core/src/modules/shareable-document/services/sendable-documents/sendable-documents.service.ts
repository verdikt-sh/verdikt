import { Injectable } from "@nestjs/common";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import type { DocumentSaveArgs } from "@repo/core/modules/shareable-document/domain/document/document.types";
import { DocumentNameDomainService } from "@repo/core/modules/shareable-document/domain/services/document-name/document-name.domain-service";

export interface SendableDocuments {
  which: "all" | "some" | "none";
  isFull: boolean;
}

@Injectable()
export class SendableDocumentsService {
  public constructor(
    private readonly storage: DeviceStorageService,
    private readonly names: DocumentNameDomainService,
  ) {}

  public async of(orgId: string): Promise<SendableDocuments> {
    const { isFull } = await this.storage.sendAnswer(orgId, "documents");
    return { which: await this.storage.documentsSent(orgId), isFull };
  }

  public canLeave(orgId: string): boolean {
    return this.storage.areSendRulesFresh(orgId);
  }

  public async pick<Row extends Pick<DocumentSaveArgs, "path" | "deletedAt">>(
    orgId: string,
    rows: readonly Row[],
  ): Promise<ReadonlySet<Row>> {
    if (!this.canLeave(orgId)) {
      return new Set();
    }
    const { isFull } = await this.of(orgId);
    return this.sentByRule(
      orgId,
      isFull ? rows.filter(({ deletedAt }) => deletedAt !== null) : rows,
    );
  }

  public async sentByRule<Row extends { path: string }>(
    orgId: string,
    rows: readonly Row[],
  ): Promise<ReadonlySet<Row>> {
    if (rows.length === 0) {
      return new Set();
    }
    const sent = await this.storage.sendsDocuments({
      orgId,
      paths: rows.map(({ path }) => this.names.nameOf(path)),
    });
    return new Set(
      rows.filter(({ path }) => sent.has(this.names.nameOf(path))),
    );
  }
}
