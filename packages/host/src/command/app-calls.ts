import type { CallPath } from "@repo/host/command/command-plan";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import type { AppAnswer, AppRequest } from "@repo/host/host-protocol";

export interface AppRequests {
  ask(request: AppRequest): Promise<AppAnswer>;
}

export interface AppCalls {
  readonly "electronBridge.verdikt:quit-answer": AppRequest;
  readonly "electronBridge.verdikt:app-move-request": AppRequest;
  readonly "electronBridge.verdikt:update-install-request": AppRequest;
  readonly "host.appShow": AppRequest;
  readonly "host.appOpen": AppRequest;
}

interface AppRefusal {
  readonly message: string;
  readonly help: string | null;
}

const REFUSALS: Readonly<Record<Exclude<AppAnswer, "done">, AppRefusal>> = {
  "not-needed": {
    message: "Verdikt is where it belongs. There is nothing to move.",
    help: null,
  },
  "outside-applications": {
    message: "Verdikt updates itself only from the Applications folder.",
    help: "verdikt app move",
  },
  "notice-only": {
    message: "This copy of Verdikt does not update itself.",
    help: "verdikt version",
  },
  failed: {
    message: "Verdikt could not do it. Its log says why.",
    help: "verdikt report create",
  },
};

export function isAppPath(path: CallPath): path is keyof AppCalls {
  return path.startsWith("electronBridge.") || path.startsWith("host.");
}

function isAppRequest(input: unknown): input is AppRequest {
  return typeof Reflect.get(Object(input), "kind") === "string";
}

export async function askTheApp(
  app: AppRequests,
  input: unknown,
): Promise<null> {
  if (!isAppRequest(input)) {
    throw new Error("the app was asked for nothing");
  }
  const answer = await app.ask(input);
  if (answer !== "done") {
    throw new CommandRefusal({ ...REFUSALS[answer], code: "COMMAND.APP" });
  }
  return null;
}
