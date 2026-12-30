import type { RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { shellWord } from "@repo/host/command/command-text";
import {
  audienceIn,
  audienceNames,
  PERSONAL,
} from "@repo/host/command/task-audience";
import type { SecretSpace } from "@repo/sdk";

export interface SecretSpaceAsked {
  readonly from: SecretSpace;
  readonly said: string | null;
  readonly undo: string;
}

export async function secretSpaceAsked(
  at: Pick<RunnerPlace, "actor" | "host" | "names" | "own">,
  { asked, help }: { asked: string | null; help: string },
): Promise<SecretSpaceAsked> {
  if (at.actor.kind !== "person") {
    if (asked !== null) {
      throw mistyped(
        "An agent keeps the secrets of its task's organization only. Leave --organization out.",
        help,
      );
    }
    return { from: { taskId: at.own.taskId }, said: null, undo: "" };
  }
  const [names, { shown }] = await Promise.all([
    audienceNames(at.host),
    at.host.server.get(),
  ]);
  const space = await spaceNamed(at, { asked, shown });
  return {
    from: { space },
    said: names.size === 0 ? null : `Organization: ${audienceIn(names, space)}`,
    undo: asked === null ? "" : ` --organization ${shellWord(asked)}`,
  };
}

async function spaceNamed(
  at: Pick<RunnerPlace, "names">,
  {
    asked,
    shown,
  }: {
    asked: string | null;
    shown: string | null;
  },
): Promise<string | null> {
  if (asked === PERSONAL || asked === "none") {
    return null;
  }
  if (asked !== null) {
    return (await at.names.organization(asked)).id;
  }
  return shown;
}
