import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import {
  sendCoverageText,
  sendRulesText,
} from "@repo/host/command/device-storage-text";

export class StorageSendsRunner implements CommandRunner<"storage sends"> {
  public async plan({
    options,
    shared,
    at,
  }: RunnerInput<"storage sends">): Promise<CommandPlan> {
    const { deviceStorage } = at.host;
    const { id: orgId } = await at.names.organization(shared.organization);
    const rules = await deviceStorage.sendRules({ orgId });
    if (!options.members) {
      return show(rules, sendRulesText(rules));
    }
    const { members } = await deviceStorage.sendCoverage({ orgId });
    return show(
      { ...rules, members },
      `${sendRulesText(rules)}\n\n${sendCoverageText({ members })}`,
    );
  }
}
