import type { RunnersOf } from "@repo/host/command/command-plan";
import { LabelHideRunner } from "@repo/host/command/runners/label/label-hide.runner";
import { LabelKeepRunner } from "@repo/host/command/runners/label/label-keep.runner";
import { LabelListRunner } from "@repo/host/command/runners/label/label-list.runner";
import { LabelRemoveRunner } from "@repo/host/command/runners/label/label-remove.runner";
import { LabelRenameRunner } from "@repo/host/command/runners/label/label-rename.runner";
import { LabelSetRunner } from "@repo/host/command/runners/label/label-set.runner";
import { LabelShowRunner } from "@repo/host/command/runners/label/label-show.runner";

export const labelRunners: RunnersOf<"label"> = {
  "label hide": new LabelHideRunner(),
  "label keep": new LabelKeepRunner(),
  "label list": new LabelListRunner(),
  "label remove": new LabelRemoveRunner(),
  "label rename": new LabelRenameRunner(),
  "label set": new LabelSetRunner(),
  "label show": new LabelShowRunner(),
};
