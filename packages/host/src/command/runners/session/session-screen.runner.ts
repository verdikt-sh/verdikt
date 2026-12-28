import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  showVerbatim,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { screenText } from "@repo/host/command/session-text";

export class SessionScreenRunner implements CommandRunner<"session screen"> {
  public async plan({
    words,
    line,
    at: { host, names },
  }: RunnerInput<"session screen">): Promise<CommandPlan> {
    const { id, title } =
      line.ownObject === null
        ? await names.find("session", words.session)
        : await names.own("session");
    const kept = await host.session.lastScreen({ sessionId: id });
    const text = kept === null ? "" : screenText(kept.screen);
    return showVerbatim(
      { sessionId: id, title, screen: kept === null ? null : text },
      text === "" ? `${quoted(title)} has no screen yet.` : text,
    );
  }
}
