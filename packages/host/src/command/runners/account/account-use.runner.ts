import {
  AgentAccounts,
  type NamedAccount,
} from "@repo/host/command/agent-accounts";
import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import { quoted } from "@repo/host/command/command-text";
import { type NamedObject, shortIdOf } from "@repo/host/command/object-names";
import type {
  ChangeSpaceAccountInput,
  SpaceChangeFacts,
} from "@repo/sdk/agent-account";

type Running = ChangeSpaceAccountInput["running"];

const HELP = "verdikt help account use";
const PERSONAL: NamedObject = { id: "personal", title: "Personal" };

const THEN: Readonly<Record<Running, string>> = {
  keep: "The sessions that run change at their next start.",
  restart: "The sessions that run restart now, and take up where they were.",
  each: "Each session that runs waits for a choice of its own.",
};

function runningOf(word: string | null): Running | null {
  if (word === null) {
    return null;
  }
  const found = (["keep", "restart", "each"] as const).find(
    (one) => one === word,
  );
  if (found === undefined) {
    throw mistyped(
      `--running takes keep, restart or each, not "${word}".`,
      HELP,
    );
  }
  return found;
}

function runningText({
  running,
  interrupted,
  inFlowRuns,
}: SpaceChangeFacts): string {
  return [
    `Sessions that run on another account: ${String(running)}.`,
    ...(interrupted === 0
      ? []
      : [`At work now, which a restart interrupts: ${String(interrupted)}.`]),
    ...(inFlowRuns === 0
      ? []
      : [
          `Playing a step of a flow, which keep their account: ${String(inFlowRuns)}.`,
        ]),
  ].join(" ");
}

export class AccountUseRunner implements CommandRunner<"account use"> {
  public async plan(input: RunnerInput<"account use">): Promise<CommandPlan> {
    const { words, shared } = input;
    if ((words.space === null) === (shared.session === null)) {
      throw mistyped(
        "Say for what: personal, an organization, or one session with --session.",
        HELP,
      );
    }
    return shared.session === null
      ? this.forSpace(input, words.space ?? PERSONAL.id)
      : this.forSession(input, shared.session);
  }

  private async forSpace(
    { words, options, at }: RunnerInput<"account use">,
    word: string,
  ): Promise<CommandPlan> {
    const asked = runningOf(options.running);
    const [{ id: accountId, title, account }, { overview, accounts }, space] =
      await Promise.all([
        new AgentAccounts(at).named(words.account),
        new AgentAccounts(at).read(),
        word.toLowerCase() === PERSONAL.id
          ? PERSONAL
          : at.names.organization(word),
      ]);
    const input = { spaceId: space.id, accountId };
    const facts = await at.host.agentAccount.changeFacts(input);
    if (asked === null && facts.running > facts.inFlowRuns) {
      throw mistyped(
        `${runningText(facts)} Say what they do with --running: keep, restart or each.`,
        HELP,
      );
    }
    const running = asked ?? "keep";
    const before =
      overview.spaces.find(
        ({ spaceId, provider }) =>
          spaceId === space.id && provider === account.provider,
      )?.accountId ?? null;
    const undo =
      before === null || before === accountId
        ? ""
        : ` Undo: verdikt account use ${shortIdOf(
            before,
            accounts.map(({ id }) => id),
          )} ${space.id === PERSONAL.id ? PERSONAL.id : shortIdOf(space.id)}`;
    const then = facts.running === 0 ? "" : ` ${THEN[running]}`;
    return {
      kind: "do",
      calls: [
        planned("agentAccount.changeSpaceAccount", {
          input: { ...input, running },
          about: {
            title,
            id: accountId,
            detail: `For: ${space.title}.${then}`,
          },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { ...input, running, before },
          text: `${space.title} now uses ${quoted(title)}.${then}${undo}`,
        }),
    };
  }

  private async forSession(
    { words, options, at }: RunnerInput<"account use">,
    word: string,
  ): Promise<CommandPlan> {
    if (options.running !== null) {
      throw mistyped("--running goes with a space, not with a session.", HELP);
    }
    const [account, { overview }, session] = await Promise.all([
      new AgentAccounts(at).named(words.account),
      new AgentAccounts(at).read(),
      at.names.find("session", word),
    ]);
    const choice =
      overview.sessions.find(({ sessionId }) => sessionId === session.id)
        ?.choice ?? null;
    if (
      choice === null ||
      ![choice.fromAccountId, choice.toAccountId].includes(account.id)
    ) {
      throw this.nothingToChoose(session, {
        account,
        isAsked: choice !== null,
      });
    }
    const restarts = account.id === choice.toAccountId;
    return {
      kind: "do",
      calls: [
        planned("agentAccount.chooseForSession", {
          input: { sessionId: session.id, accountId: account.id },
          about: {
            title: account.title,
            id: account.id,
            detail: `Session: ${session.title}.${restarts ? " It restarts, and takes up where it was." : ""}`,
          },
        }),
      ],
      after: () =>
        Promise.resolve({
          data: { sessionId: session.id, accountId: account.id },
          text: `${quoted(session.title)} ${restarts ? "restarts on" : "stays on"} ${quoted(account.title)}.`,
        }),
    };
  }

  private nothingToChoose(
    session: NamedObject,
    { account, isAsked }: { account: NamedAccount; isAsked: boolean },
  ): CommandRefusal {
    return new CommandRefusal({
      code: "COMMAND.NOTHING_TO_CHOOSE",
      message: isAsked
        ? `${quoted(account.title)} is not one of the two accounts ${quoted(session.title)} can take.`
        : `${quoted(session.title)} waits for no choice of account. A session takes the account of its space.`,
      help: "verdikt account list",
    });
  }
}
