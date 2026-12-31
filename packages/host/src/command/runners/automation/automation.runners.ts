import type { RunnersOf } from "@repo/host/command/command-plan";
import { AutomationApproveRunner } from "@repo/host/command/runners/automation/automation-approve.runner";
import { AutomationArchivedRunner } from "@repo/host/command/runners/automation/automation-archived.runner";
import { AutomationChangeRunner } from "@repo/host/command/runners/automation/automation-change.runner";
import { AutomationCreateRunner } from "@repo/host/command/runners/automation/automation-create.runner";
import { AutomationDeleteRunner } from "@repo/host/command/runners/automation/automation-delete.runner";
import { AutomationListRunner } from "@repo/host/command/runners/automation/automation-list.runner";
import { AutomationLookRunner } from "@repo/host/command/runners/automation/automation-look.runner";
import { AutomationOffRunner } from "@repo/host/command/runners/automation/automation-off.runner";
import { AutomationOnRunner } from "@repo/host/command/runners/automation/automation-on.runner";
import { AutomationPreviewRunner } from "@repo/host/command/runners/automation/automation-preview.runner";
import { AutomationResumeRunner } from "@repo/host/command/runners/automation/automation-resume.runner";
import { AutomationRunRunner } from "@repo/host/command/runners/automation/automation-run.runner";
import { AutomationRunsRunner } from "@repo/host/command/runners/automation/automation-runs.runner";
import { AutomationShowRunner } from "@repo/host/command/runners/automation/automation-show.runner";
import { AutomationSkipRunner } from "@repo/host/command/runners/automation/automation-skip.runner";

export const automationRunners: RunnersOf<"automation"> = {
  "automation list": new AutomationListRunner(),
  "automation show": new AutomationShowRunner(),
  "automation create": new AutomationCreateRunner(),
  "automation change": new AutomationChangeRunner(),
  "automation on": new AutomationOnRunner(),
  "automation off": new AutomationOffRunner(),
  "automation delete": new AutomationDeleteRunner(),
  "automation run": new AutomationRunRunner(),
  "automation runs": new AutomationRunsRunner(),
  "automation approve": new AutomationApproveRunner(),
  "automation skip": new AutomationSkipRunner(),
  "automation look": new AutomationLookRunner(),
  "automation resume": new AutomationResumeRunner(),
  "automation preview": new AutomationPreviewRunner(),
  "automation archived": new AutomationArchivedRunner(),
};
