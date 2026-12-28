import { breakingText } from "@repo/host/command/breaking-text";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";

const GUIDE =
  "https://github.com/verdikt-sh/verdikt/blob/main/docs/self-hosting.md#update";
const FORWARD_ONLY =
  "The database only moves forward: take a backup first, going back needs it.";

export class OrganizationUpdateRunner implements CommandRunner<"organization update"> {
  public async plan({
    words,
    at,
  }: RunnerInput<"organization update">): Promise<CommandPlan> {
    const { id, title } = await at.names.organization(words.organization);
    const update = await at.host.serverUpdate.read({ orgId: id });
    if (update === null) {
      throw new CommandRefusal({
        code: "COMMAND.NOT_ADMIN",
        message: `Only an owner or an admin of ${quoted(title)} updates its server.`,
      });
    }
    const { offered, way, version } = update;
    if (offered === null) {
      throw new CommandRefusal({
        code: "COMMAND.NO_UPDATE",
        message: `Verdikt knows no newer version for the server of ${quoted(title)}.`,
        help: "verdikt organization updates",
      });
    }
    if (way === "unknown") {
      throw new CommandRefusal({
        code: "COMMAND.UPDATE_UNREAD",
        message: `The server of ${quoted(title)} did not say how it updates. Try again in a moment.`,
        help: "verdikt organization updates",
      });
    }
    if (way === "none") {
      throw new CommandRefusal({
        code: "COMMAND.UPDATE_BY_HAND",
        message: `The server of ${quoted(title)} cannot update itself. Follow ${GUIDE}`,
      });
    }
    const breaks = breakingText(offered.breaking);
    const detail = [
      `From ${version ?? "an unknown version"} to ${offered.version}, for everybody.`,
      FORWARD_ONLY,
      ...(breaks === null ? [] : [breaks]),
    ].join("\n");
    return {
      kind: "do",
      preview: `${detail}\nNothing was done.`,
      calls: [
        planned("serverUpdate.start", {
          input: { orgId: id, version: offered.version },
          about: { title, id, detail },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { orgId: id, from: version, to: offered.version },
          text: `The server of ${quoted(title)} updates to ${offered.version}. Follow it with: verdikt organization updates`,
        }),
    };
  }
}
