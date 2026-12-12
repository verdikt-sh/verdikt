import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import {
  documentContentHash,
  isDocumentText,
} from "@repo/server-contract/document-content";
import {
  isTextDocumentKind,
  LEGACY_DOCUMENT_SETTINGS,
  type Sharing,
  sharingOf,
  sizeSharingOf,
} from "@repo/server-contract/document-path";

import { AccountsService } from "~/accounts/accounts.service";
import {
  BLOB_STORE_PORT,
  type BlobStorePort,
} from "~/documents/adapters/blob-store/blob-store.port";
import {
  UploadDocumentCommand,
  type UploadDocumentProps,
} from "~/documents/commands/upload-document/upload-document.command";
import type { UploadDocumentResponseDto } from "~/documents/commands/upload-document/upload-document.response.dto";
import { DocumentSettingsRepository } from "~/documents/database/document-settings.repository";
import { blobKeyOf } from "~/documents/domain/document/blob-key";
import {
  DocumentHashMismatchException,
  DocumentKindNotKeptException,
  DocumentNotTextException,
  DocumentTooLargeException,
} from "~/documents/domain/document/document.exceptions";

interface UploadRule {
  sharing: Sharing;
  text: boolean;
}

@CommandHandler(UploadDocumentCommand)
@Injectable()
export class UploadDocumentCommandHandler implements ICommandHandler<UploadDocumentCommand> {
  public constructor(
    @Inject(BLOB_STORE_PORT) private readonly blobs: BlobStorePort,
    private readonly accounts: AccountsService,
    private readonly settings: DocumentSettingsRepository,
  ) {}

  public async execute({
    props,
  }: UploadDocumentCommand): Promise<UploadDocumentResponseDto> {
    const hash = await documentContentHash(props.bytes);
    if (hash !== props.hash) {
      throw new DocumentHashMismatchException();
    }
    await this.refuseUnkept(props);
    await this.blobs.put({
      key: blobKeyOf(this.accounts.organizationId(), hash),
      bytes: props.bytes,
    });
    return { stored: true };
  }

  private async refuseUnkept(props: UploadDocumentProps): Promise<void> {
    const { sharing, text } = await this.ruleOf(props);
    if (sharing !== "shared") {
      throw sharing.notShared === "kind"
        ? new DocumentKindNotKeptException()
        : new DocumentTooLargeException();
    }
    if (text && !isDocumentText(props.bytes)) {
      throw new DocumentNotTextException();
    }
  }

  private async ruleOf({
    kind,
    bytes,
  }: UploadDocumentProps): Promise<UploadRule> {
    if (kind === null) {
      return {
        sharing: sizeSharingOf(
          bytes.byteLength,
          LEGACY_DOCUMENT_SETTINGS.maxBytes,
        ),
        text: true,
      };
    }
    return {
      sharing: sharingOf(kind, bytes.byteLength, await this.settings.read()),
      text: isTextDocumentKind(kind),
    };
  }
}
