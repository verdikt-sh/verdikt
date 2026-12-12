import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

type Scenario = {
  models: unknown[];
  appliedModel: string | null;
  ownSettings: Record<string, unknown> | null;
  silent: boolean;
};

type TitleScenario = { title: string | null; titleDelayMs: number };

type ReportScenario = {
  writing: string | null;
  comparing: string | null;
  reportDelayMs: number;
};

type Request = { requestId: string; subtype: string };

const WRITING = "<words>";
const COMPARING = "<report>";

const UNSUPPORTED = "Unsupported control request subtype";

type ReadScenario = Partial<Scenario & TitleScenario & ReportScenario>;

function readScenario(file: string | null): ReadScenario | null {
  if (file === null) {
    return null;
  }
  return JSON.parse(readFileSync(file, "utf8")) as ReadScenario;
}

function scenarioOf(read: ReadScenario | null): Scenario | null {
  if (read?.models === undefined) {
    return null;
  }
  return {
    models: read.models,
    appliedModel: read.appliedModel ?? null,
    ownSettings: read.ownSettings ?? null,
    silent: read.silent ?? false,
  };
}

function titleScenarioOf(read: ReadScenario | null): TitleScenario {
  return {
    title: read?.title ?? null,
    titleDelayMs: read?.titleDelayMs ?? 0,
  };
}

function record(line: Record<string, unknown>): void {
  const stateFile = process.env.FAKE_CLAUDE_PRINT_STATE ?? null;
  if (stateFile !== null && stateFile !== "") {
    appendFileSync(stateFile, `${JSON.stringify(line)}\n`);
  }
}

async function answerReport(
  prompt: string,
  read: ReadScenario | null,
): Promise<never> {
  record({
    kind: "report",
    args: process.argv.slice(2),
    cwd: process.cwd(),
    prompt,
    pid: process.pid,
  });
  const answer = prompt.startsWith(WRITING) ? read?.writing : read?.comparing;
  await new Promise((resolve) => setTimeout(resolve, read?.reportDelayMs ?? 0));
  if (typeof answer !== "string") {
    process.exit(1);
  }
  process.stdout.write(`${answer}\n`);
  process.exit(0);
}

async function answerPrint(read: ReadScenario | null): Promise<never> {
  let prompt = "";
  for await (const chunk of process.stdin) {
    prompt += String(chunk);
  }
  return prompt.startsWith(WRITING) || prompt.startsWith(COMPARING)
    ? answerReport(prompt, read)
    : answerTitle(prompt, titleScenarioOf(read));
}

async function answerTitle(
  prompt: string,
  scenario: TitleScenario,
): Promise<never> {
  record({
    kind: "title",
    args: process.argv.slice(2),
    cwd: process.cwd(),
    prompt,
    entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT ?? null,
  });
  if (scenario.title === null) {
    process.exit(1);
  }
  await new Promise((resolve) => setTimeout(resolve, scenario.titleDelayMs));
  process.stdout.write(`${scenario.title}\n`);
  process.exit(0);
}

function requestOf(line: string): Request | null {
  try {
    const message = JSON.parse(line) as {
      type?: unknown;
      request_id?: unknown;
      request?: { subtype?: unknown };
    };
    if (
      message.type !== "control_request" ||
      typeof message.request_id !== "string" ||
      typeof message.request?.subtype !== "string"
    ) {
      return null;
    }
    return { requestId: message.request_id, subtype: message.request.subtype };
  } catch {
    return null;
  }
}

function success(requestId: string, response: unknown): string {
  return JSON.stringify({
    type: "control_response",
    response: { subtype: "success", request_id: requestId, response },
  });
}

function failure(requestId: string, error: string): string {
  return JSON.stringify({
    type: "control_response",
    response: { subtype: "error", request_id: requestId, error },
  });
}

function answerOf(
  { requestId, subtype }: Request,
  scenario: Scenario | null,
): string {
  if (subtype === "initialize") {
    return success(requestId, { commands: [], models: [] });
  }
  if (scenario === null) {
    return failure(requestId, `${UNSUPPORTED}: ${subtype}`);
  }
  if (subtype === "list_models") {
    return success(requestId, { models: scenario.models });
  }
  if (subtype === "get_settings") {
    return success(requestId, {
      applied: { model: scenario.appliedModel },
      ...(scenario.ownSettings === null
        ? {}
        : {
            sources: [
              { source: "userSettings", settings: scenario.ownSettings },
              { source: "flagSettings", settings: { disableAllHooks: true } },
            ],
          }),
    });
  }
  return failure(requestId, `${UNSUPPORTED}: ${subtype}`);
}

const scenarioFile = process.env.FAKE_CLAUDE_PRINT ?? null;
const read = readScenario(scenarioFile === "" ? null : scenarioFile);

if (!process.argv.includes("stream-json")) {
  await answerPrint(read);
}

record({ kind: "probe", args: process.argv.slice(2), cwd: process.cwd() });

const scenario = scenarioOf(read);

process.stdout.write(
  `${JSON.stringify({ type: "system", subtype: "init", session_id: "fake" })}\n`,
);

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const request = requestOf(line);
  if (request === null || scenario?.silent === true) {
    return;
  }
  process.stdout.write(`${answerOf(request, scenario)}\n`);
});
lines.on("close", () => {
  process.exit(0);
});
