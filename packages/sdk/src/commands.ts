import { agentAccountCommands } from "./agent-account.commands.js";
import { agentProviderCommands } from "./agent-provider.commands.js";
import { archiveCommands } from "./archive.commands.js";
import { automationCommands } from "./automation.commands.js";
import { checkpointCommands } from "./checkpoint.commands.js";
import type {
  CardNamed,
  CommandCard,
  CommandNamesOf,
  CommandsOf,
  EveryCard,
  PartsMissing,
} from "./command-card.js";
import { commandInstallCommands } from "./command-install.commands.js";
import { commandQuestionCommands } from "./command-question.commands.js";
import { commentCommands } from "./comment.commands.js";
import { costCommands } from "./cost.commands.js";
import { deviceStorageCommands } from "./device-storage.commands.js";
import { documentCommands } from "./document.commands.js";
import { electronBridgeCommands } from "./electron-bridge.commands.js";
import { exportCommands } from "./export.commands.js";
import { flowSecretCommands } from "./flow-secret.commands.js";
import { flowCommands } from "./flow.commands.js";
import { COMMAND_NOUNS, hostCommands } from "./host.commands.js";
import type { HostContract } from "./index.js";
import { insightsCommands } from "./insights.commands.js";
import { labelCommands } from "./label.commands.js";
import { mcpServerCommands } from "./mcp-server.commands.js";
import { notificationCommands } from "./notification.commands.js";
import { openInCommands } from "./open-in.commands.js";
import { preferenceCommands } from "./preference.commands.js";
import { problemReportCommands } from "./problem-report.commands.js";
import { releaseCommands } from "./release.commands.js";
import { repoCommands } from "./repo.commands.js";
import { scriptCommands } from "./script.commands.js";
import { serverUpdateCommands } from "./server-update.commands.js";
import { serverCommands } from "./server.commands.js";
import { sessionCommands } from "./session.commands.js";
import { skillCommands } from "./skill.commands.js";
import { syncCommands } from "./sync.commands.js";
import { systemCommands } from "./system.commands.js";
import { taskPanelCommands } from "./task-panel.commands.js";
import { taskCommands } from "./task.commands.js";
import { teamCommands } from "./team.commands.js";
import { terminalCommands } from "./terminal.commands.js";
import { toolCommands } from "./tool.commands.js";
import { variantCommands } from "./variant.commands.js";

export * from "./command-card.js";
export { COMMAND_NOUNS, electronBridgeCommands, hostCommands };

export const procedureCommands = {
  system: systemCommands,
  release: releaseCommands,
  terminal: terminalCommands,
  task: taskCommands,
  session: sessionCommands,
  repo: repoCommands,
  sync: syncCommands,
  preference: preferenceCommands,
  openIn: openInCommands,
  agentProvider: agentProviderCommands,
  server: serverCommands,
  serverUpdate: serverUpdateCommands,
  script: scriptCommands,
  document: documentCommands,
  skill: skillCommands,
  flow: flowCommands,
  flowSecret: flowSecretCommands,
  mcpServer: mcpServerCommands,
  comment: commentCommands,
  checkpoint: checkpointCommands,
  export: exportCommands,
  insights: insightsCommands,
  deviceStorage: deviceStorageCommands,
  team: teamCommands,
  notification: notificationCommands,
  taskPanel: taskPanelCommands,
  problemReport: problemReportCommands,
  variant: variantCommands,
  tool: toolCommands,
  commandQuestion: commandQuestionCommands,
  commandInstall: commandInstallCommands,
  agentAccount: agentAccountCommands,
  archive: archiveCommands,
  automation: automationCommands,
  label: labelCommands,
  cost: costCommands,
} as const satisfies {
  readonly [Module in keyof HostContract]: CommandsOf<HostContract[Module]>;
};

const everyTable = {
  ...procedureCommands,
  electronBridge: electronBridgeCommands,
  host: hostCommands,
} as const;

type Tables = typeof everyTable;

export type CommandName = CommandNamesOf<EveryCard<Tables>>;

export type CardOf<Name extends CommandName> = CardNamed<
  EveryCard<Tables>,
  Name
>;

type Dangling = PartsMissing<Tables, CommandName>;

export const everyPartHasItsCommand: [Dangling] extends [never]
  ? true
  : Dangling = true;

export interface PlacedCard {
  readonly table: string;
  readonly key: string;
  readonly card: CommandCard;
}

export function everyPlacedCard(): PlacedCard[] {
  return Object.entries(everyTable).flatMap(([table, cards]) =>
    Object.entries(cards).map(([key, card]: [string, CommandCard]) => ({
      table,
      key,
      card,
    })),
  );
}
