import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { DiscardLocalCommand } from "@repo/core/modules/flow/commands/discard-local/discard-local.command";
import type { DiscardLocalResponseDto } from "@repo/core/modules/flow/commands/discard-local/discard-local.response.dto";
import {
  FlowLocalNotDiscardedException,
  FlowNotFoundException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { FlowLocalChangesService } from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";

@CommandHandler(DiscardLocalCommand)
@Injectable()
export class DiscardLocalCommandHandler implements ICommandHandler<DiscardLocalCommand> {
  public constructor(
    private readonly catalog: FlowCatalogService,
    private readonly changes: FlowLocalChangesService,
  ) {}

  public async execute({
    props,
  }: DiscardLocalCommand): Promise<DiscardLocalResponseDto> {
    const local = await this.catalog.localOf(props.id);
    if (local === null) {
      throw new FlowNotFoundException("this flow has no local copy", {
        metadata: { id: props.id },
      });
    }
    if (local.draft) {
      throw new FlowLocalNotDiscardedException(
        "a local draft has no base to put back",
        { metadata: { id: props.id } },
      );
    }
    const discarded = await this.changes.discard({
      root: local.root,
      base: local.base,
      files: local.local.files,
      listed: props.files,
      onlyWith: null,
    });
    if (discarded === null) {
      throw new FlowLocalNotDiscardedException(
        "some local files of a flow could not be put back",
        { metadata: { id: props.id } },
      );
    }
    return discarded;
  }
}
