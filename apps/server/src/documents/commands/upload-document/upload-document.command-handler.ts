import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import {
  documentContentHash,
  isDocumentText,
} from "@repo/server-contract/document-content";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { UploadDocumentCommand } from "~/documents/commands/upload-document/upload-document.command";
import type { UploadDocumentResponseDto } from "~/documents/commands/upload-document/upload-document.response.dto";
import { blobKeyOf } from "~/documents/domain/document/blob-key";
import {
  DocumentHashMismatchException,
  DocumentNotTextException,
} from "~/documents/domain/document/document.exceptions";

@CommandHandler(UploadDocumentCommand)
@Injectable()
export class UploadDocumentCommandHandler implements ICommandHandler<UploadDocumentCommand> {
  public constructor(
    private readonly blobs: BlobStoreService,
    private readonly accounts: AccountsService,
  ) {}

  public async execute({
    props,
  }: UploadDocumentCommand): Promise<UploadDocumentResponseDto> {
    const hash = await documentContentHash(props.bytes);
    if (hash !== props.hash) {
      throw new DocumentHashMismatchException();
    }
    if (!isDocumentText(props.bytes)) {
      throw new DocumentNotTextException();
    }
    await this.blobs.put({
      key: blobKeyOf(this.accounts.organizationId(), hash),
      bytes: props.bytes,
    });
    return { stored: true };
  }
}
