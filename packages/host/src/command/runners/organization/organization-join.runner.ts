import { accessLinkIn } from "@repo/host/command/access-links";
import {
  type CommandPlan,
  type CommandRunner,
  isAnswerOf,
  planned,
  type PlannedCall,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { shortIdOf } from "@repo/host/command/object-names";
import { accessLinkPasswordSchema } from "@repo/sdk";

interface LinkWaiting {
  readonly title: string;
  readonly isReset: boolean;
  readonly email: string | null;
  readonly name: string | null;
  readonly copies: boolean;
  readonly opening: readonly PlannedCall[];
}

const HELP = "verdikt help organization join";
const COPIES =
  "Your conversations are copied to the server and shown to no other member. They hold what your agents read and ran.";
const SHORTEST_PASSWORD = accessLinkPasswordSchema.minLength ?? 1;
const PASSWORD_LABEL = `New password, ${String(SHORTEST_PASSWORD)} characters at least`;

export class OrganizationJoinRunner implements CommandRunner<"organization join"> {
  public async plan(
    input: RunnerInput<"organization join">,
  ): Promise<CommandPlan> {
    const { words, options, at } = input;
    if (options.cancel) {
      if (words.link !== null) {
        throw mistyped("--cancel takes no link.", HELP);
      }
      return {
        kind: "do",
        calls: [
          planned("server.dismissAccessLink", {
            input: undefined,
            about: { title: null },
          }),
        ],
        after: () =>
          Promise.resolve({ data: null, text: "Forgot the link that waited." }),
      };
    }
    const { title, isReset, opening, copies, ...known } =
      words.link === null ? await this.waiting(input) : this.given(words.link);
    const email = options.email ?? known.email;
    if (!isReset && email === null) {
      throw mistyped("Say the email of your account with --email.", HELP);
    }
    return {
      kind: "do",
      calls: [
        ...opening,
        planned("server.acceptAccessLink", {
          input: {
            email: isReset ? null : email,
            password: "",
            name: isReset ? null : (options.name ?? known.name),
          },
          about: {
            title,
            detail: copies ? COPIES : null,
            hidden: {
              field: "password",
              label: PASSWORD_LABEL,
              atLeast: SHORTEST_PASSWORD,
            },
          },
        }),
      ],
      after: async (answers) => {
        const [joined] = answers.flatMap((answer) =>
          isAnswerOf("server.acceptAccessLink", answer) ? [answer.output] : [],
        );
        const { connections } = await at.host.server.get();
        const found =
          connections.find(({ orgId }) => orgId === joined?.orgId) ?? null;
        const name = quoted(found?.organisation.name ?? title);
        const isNews = !copies && found?.copiesConversations === true;
        const id = found === null ? null : shortIdOf(found.orgId);
        return {
          data: found ?? joined ?? null,
          text: `${isReset ? `Set a new password, and connected to ${name}.` : `Joined ${name}.`}${id === null ? "" : ` Undo: verdikt organization disconnect ${id}`}${isNews ? `\n${COPIES}` : ""}`,
        };
      },
    };
  }

  private given(word: string): LinkWaiting {
    const link = accessLinkIn(word);
    const title = URL.parse(link.server)?.host ?? link.server;
    return {
      title,
      isReset: link.kind === "reset",
      email: null,
      name: null,
      copies: false,
      opening: [
        planned("server.openAccessLink", { input: link, about: { title } }),
      ],
    };
  }

  private async waiting({
    at,
  }: RunnerInput<"organization join">): Promise<LinkWaiting> {
    const { link, suggestedName } = await at.host.server.getAccessLink();
    if (link === null) {
      throw mistyped("No link waits. Give the one you received.", HELP);
    }
    const title = link.organisation?.name ?? link.server.host;
    if (link.state !== "valid") {
      throw new CommandRefusal({
        code: "COMMAND.LINK_SPENT",
        message: `The link to ${quoted(title)} is ${link.state}. Ask for a new one.`,
        help: "verdikt organization join --cancel",
      });
    }
    return {
      title,
      isReset: link.kind === "reset",
      email: link.email,
      name: suggestedName,
      copies: link.copiesConversations,
      opening: [],
    };
  }
}
