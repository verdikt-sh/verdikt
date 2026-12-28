import { Injectable } from "@nestjs/common";
import type { CostLine } from "@repo/core/modules/cost/domain/cost-line/cost-line.types";
import type { CostLabels } from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import type { NamedNow } from "@repo/core/modules/cost/domain/services/cost-label/cost-label.domain-service";
import type { CostReader } from "@repo/core/modules/cost/services/cost-reader/cost-reader.service";
import { LabelService } from "@repo/core/modules/label/label.service";

@Injectable()
export class CostLabelsService {
  public constructor(private readonly labels: LabelService) {}

  public async of(lines: readonly CostLine[]): Promise<CostLabels> {
    const shown = await this.labels.shownOn([
      ...new Set(lines.map(({ taskId }) => taskId)),
    ]);
    return new Map(
      [...shown].map(([taskId, labels]) => [
        taskId,
        new Map(labels.map((label) => [label.key, label])),
      ]),
    );
  }

  public async renamedFor({
    personal,
    spaces,
  }: CostReader): Promise<NamedNow[]> {
    const places = [...(personal ? [null] : []), ...spaces.keys()];
    const renamed = await Promise.all(
      places.map((orgId) => this.labels.renamedIn(orgId)),
    );
    return renamed.flat();
  }
}
