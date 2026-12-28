import { Injectable, type OnModuleInit } from "@nestjs/common";
import { LabelReadService } from "@repo/core/modules/label/services/label-read/label-read.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

@Injectable()
export class LabelToolService implements OnModuleInit {
  public constructor(
    private readonly reads: LabelReadService,
    private readonly tools: ToolService,
  ) {}

  public onModuleInit(): void {
    this.tools.tellLabelsWith(
      async (taskId) => (await this.reads.shownOn([taskId])).get(taskId) ?? [],
    );
  }
}
