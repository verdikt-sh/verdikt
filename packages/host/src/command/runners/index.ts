import type { AnyRunner, CommandRunner } from "@repo/host/command/command-plan";
import { accountRunners } from "@repo/host/command/runners/account/account.runners";
import { agentRunners } from "@repo/host/command/runners/agent/agent.runners";
import { appRunners } from "@repo/host/command/runners/app/app.runners";
import { automationRunners } from "@repo/host/command/runners/automation/automation.runners";
import { commandLineRunners } from "@repo/host/command/runners/command-line/command-line.runners";
import { commentRunners } from "@repo/host/command/runners/comment/comment.runners";
import { completionRunners } from "@repo/host/command/runners/completion/completion.runners";
import { costRunners } from "@repo/host/command/runners/cost/cost.runners";
import { deviceRunners } from "@repo/host/command/runners/device/device.runners";
import { diagnosticsRunners } from "@repo/host/command/runners/diagnostics/diagnostics.runners";
import { documentRunners } from "@repo/host/command/runners/document/document.runners";
import { exportRunners } from "@repo/host/command/runners/export/export.runners";
import { fileRunners } from "@repo/host/command/runners/file/file.runners";
import { flowRunners } from "@repo/host/command/runners/flow/flow.runners";
import { frictionRunners } from "@repo/host/command/runners/friction/friction.runners";
import { helpRunners } from "@repo/host/command/runners/help/help.runners";
import { insightsRunners } from "@repo/host/command/runners/insights/insights.runners";
import { labelRunners } from "@repo/host/command/runners/label/label.runners";
import { mcpRunners } from "@repo/host/command/runners/mcp/mcp.runners";
import { memberRunners } from "@repo/host/command/runners/member/member.runners";
import { notificationRunners } from "@repo/host/command/runners/notification/notification.runners";
import { openRunners } from "@repo/host/command/runners/open/open.runners";
import { organizationRunners } from "@repo/host/command/runners/organization/organization.runners";
import { outputRunners } from "@repo/host/command/runners/output/output.runners";
import { preferenceRunners } from "@repo/host/command/runners/preference/preference.runners";
import { questionRunners } from "@repo/host/command/runners/question/question.runners";
import { repoRunners } from "@repo/host/command/runners/repo/repo.runners";
import { reportRunners } from "@repo/host/command/runners/report/report.runners";
import { runRunners } from "@repo/host/command/runners/run/run.runners";
import { scriptRunners } from "@repo/host/command/runners/script/script.runners";
import { searchRunners } from "@repo/host/command/runners/search/search.runners";
import { secretRunners } from "@repo/host/command/runners/secret/secret.runners";
import { sessionRunners } from "@repo/host/command/runners/session/session.runners";
import { shortcutRunners } from "@repo/host/command/runners/shortcut/shortcut.runners";
import { skillRunners } from "@repo/host/command/runners/skill/skill.runners";
import { stepRunners } from "@repo/host/command/runners/step/step.runners";
import { storageRunners } from "@repo/host/command/runners/storage/storage.runners";
import { syncRunners } from "@repo/host/command/runners/sync/sync.runners";
import { taskRunners } from "@repo/host/command/runners/task/task.runners";
import { toolRunners } from "@repo/host/command/runners/tool/tool.runners";
import { updateRunners } from "@repo/host/command/runners/update/update.runners";
import { variantRunners } from "@repo/host/command/runners/variant/variant.runners";
import { versionRunners } from "@repo/host/command/runners/version/version.runners";
import type { CommandName } from "@repo/sdk/commands";

type Runners = { readonly [Name in CommandName]: CommandRunner<Name> };

const everyRunner: Runners = {
  ...accountRunners,
  ...agentRunners,
  ...appRunners,
  ...automationRunners,
  ...commandLineRunners,
  ...commentRunners,
  ...completionRunners,
  ...costRunners,
  ...deviceRunners,
  ...diagnosticsRunners,
  ...documentRunners,
  ...exportRunners,
  ...fileRunners,
  ...flowRunners,
  ...frictionRunners,
  ...helpRunners,
  ...insightsRunners,
  ...labelRunners,
  ...mcpRunners,
  ...memberRunners,
  ...notificationRunners,
  ...openRunners,
  ...organizationRunners,
  ...outputRunners,
  ...preferenceRunners,
  ...questionRunners,
  ...repoRunners,
  ...reportRunners,
  ...runRunners,
  ...scriptRunners,
  ...searchRunners,
  ...secretRunners,
  ...sessionRunners,
  ...shortcutRunners,
  ...skillRunners,
  ...stepRunners,
  ...storageRunners,
  ...syncRunners,
  ...taskRunners,
  ...toolRunners,
  ...updateRunners,
  ...variantRunners,
  ...versionRunners,
};

function isRunner(value: unknown): value is AnyRunner {
  return typeof Reflect.get(Object(value), "plan") === "function";
}

export function runnerOf(name: string): AnyRunner | null {
  const found: unknown = Reflect.get(everyRunner, name);
  return isRunner(found) ? found : null;
}
