import {
  routeOf,
  routeSchema,
  versionProblem,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-route.schema";
import {
  AGENT_SECRETS_PROBLEM,
  INPUT_KEYS,
  inputsSchema,
  OUTPUT_KEYS,
  outputsSchema,
  SECRETS_KEY,
  secretsSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-values.schema";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import {
  EXCERPT_LINES_AROUND,
  YAML_NOT_VALID,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  FlowDefinition,
  FlowFile,
  FlowProblem,
  ProblemPlace,
  SourceLine,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FLOW_PERMISSIONS,
  FLOW_VERSIONS,
  TRANSITIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  DEFAULT_SCRIPT_TIMEOUT_MS,
  ScriptPathDomainService,
} from "@repo/core/modules/flow/domain/services/script-path/script-path.domain-service";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import {
  type Document,
  isMap,
  isNode,
  isScalar,
  LineCounter,
  parseDocument,
  type YAMLError,
} from "yaml";
import { z } from "zod";

const MAX_KEY_DISTANCE = 2;

const RESERVED_ID_PREFIX = "__";

const stepIdSchema = z
  .string()
  .trim()
  .min(1, "a step id is not empty")
  .regex(/^\S+$/u, "a step id has no space")
  .refine(
    (id) => !id.startsWith(RESERVED_ID_PREFIX),
    `a step id does not start with ${RESERVED_ID_PREFIX}`,
  );

const skillStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  skill: z.string().trim().min(1),
  args: z.string().trim().min(1).nullable().default(null),
  transition: z.enum(TRANSITIONS).default("waits"),
  model: z.string().trim().min(1).nullable().default(null),
  effort: z.enum(SESSION_EFFORTS).nullable().default(null),
  outputs: outputsSchema,
  ...routeSchema,
});

const runStepSchema = z.strictObject({
  id: stepIdSchema.nullable().default(null),
  run: z
    .string()
    .trim()
    .min(1, "a run: path is not empty")
    .refine(
      (run) => !run.includes("${{"),
      "a run: line takes no ${{ }}: a script reads its inputs on stdin",
    ),
  timeout: z
    .union([z.string(), z.number()])
    .transform(String)
    .nullable()
    .default(null),
  outputs: outputsSchema,
  secrets: secretsSchema,
  ...routeSchema,
});

const STEP_KEYS: readonly string[] = [
  ...new Set([
    ...skillStepSchema
      .keyof()
      .options.map((key) => (key === "transition" ? "then" : key)),
    ...runStepSchema.keyof().options,
  ]),
];

const NO_SKILL_PROBLEM = "no-skill";

const TIMEOUT_PROBLEM = "a timeout is 90s, 10m or 2h, from 1s to 24h";

const RUN_KEY = "run";

const scriptPaths = new ScriptPathDomainService();

function addIssueOf(
  context: z.RefinementCtx,
  issue: z.core.$ZodIssue | undefined,
): void {
  const path = (issue?.path ?? []).map((key) =>
    key === "transition" ? "then" : key,
  );
  if (issue?.code === "unrecognized_keys") {
    context.addIssue({ code: "unrecognized_keys", keys: issue.keys, path });
    return;
  }
  context.addIssue({
    code: "custom",
    message: issue?.message ?? "invalid step",
    path,
  });
}

function scriptStepOf(
  raw: Record<string, unknown>,
  context: z.RefinementCtx,
): Step {
  if ("then" in raw) {
    context.addIssue({
      code: "custom",
      message: "a run: step goes on by itself and has no then:",
      path: [RUN_KEY],
    });
    return z.NEVER;
  }
  const parsed = runStepSchema.safeParse(raw);
  if (!parsed.success) {
    addIssueOf(context, parsed.error.issues[0]);
    return z.NEVER;
  }
  const { id, run, timeout, outputs, secrets, ...keys } = parsed.data;
  const { path, problem } = scriptPaths.normalised(run);
  const timeoutMs =
    timeout === null
      ? DEFAULT_SCRIPT_TIMEOUT_MS
      : scriptPaths.timeoutMs(timeout.trim());
  const refused = problem ?? (timeoutMs === null ? TIMEOUT_PROBLEM : null);
  if (refused !== null || timeoutMs === null) {
    context.addIssue({
      code: "custom",
      message: refused ?? TIMEOUT_PROBLEM,
      path: [RUN_KEY],
    });
    return z.NEVER;
  }
  const route = routeOf(keys, context);
  return {
    kind: "script",
    id,
    path,
    timeoutMs,
    place: null,
    outputs,
    route: route === null ? null : { ...route, place: null },
    secrets,
  };
}

const stepSchema = z
  .record(z.string(), z.unknown())
  .transform((raw, context): Step => {
    if ("run" in raw && !("skill" in raw)) {
      return scriptStepOf(raw, context);
    }
    if (!("skill" in raw)) {
      const type = Object.keys(raw).find((key) => !STEP_KEYS.includes(key));
      if (type !== undefined) {
        return { kind: "unknown", type };
      }
      context.addIssue({
        code: "custom",
        params: { problem: NO_SKILL_PROBLEM },
      });
      return z.NEVER;
    }
    if (SECRETS_KEY in raw) {
      context.addIssue({
        code: "custom",
        message: AGENT_SECRETS_PROBLEM,
        path: [SECRETS_KEY],
      });
      return z.NEVER;
    }
    const { then: transition, ...rest } = raw;
    const parsed = skillStepSchema.safeParse({ ...rest, transition });
    if (!parsed.success) {
      addIssueOf(context, parsed.error.issues[0]);
      return z.NEVER;
    }
    const { answer, next, max, on_fail: onFail, ...step } = parsed.data;
    const route = routeOf({ answer, next, max, on_fail: onFail }, context);
    return {
      kind: "skill",
      ...step,
      place: null,
      route: route === null ? null : { ...route, place: null },
    };
  });

const flowSchema = z.strictObject({
  version: z
    .union(
      FLOW_VERSIONS.map((version) => z.literal(version)),
      "version: is 1 or 2",
    )
    .default(1),
  description: z.string().nullable().default(null),
  inputs: inputsSchema,
  model: z.string().trim().min(1).nullable().default(null),
  effort: z.enum(SESSION_EFFORTS).nullable().default(null),
  permissions: z.enum(FLOW_PERMISSIONS).nullable().default(null),
  requires: z
    .array(z.string().trim().min(1, "a command of requires: is not empty"))
    .default([]),
  steps: z.array(stepSchema).nullable().default(null),
});

const FLOW_KEYS: readonly string[] = flowSchema.keyof().options;

type Path = readonly PropertyKey[];

interface Spot {
  offset: number;
  end: number | null;
}

interface Source {
  text: string;
  lines: LineCounter;
}

const ROUTE_KEYS = ["next", "on_fail"] as const;

function routeSpot(document: Document, index: number): Spot | null {
  for (const key of ROUTE_KEYS) {
    const spot = keySpot(document, { path: ["steps", index], key });
    if (spot !== null) {
      return spot;
    }
  }
  return null;
}

function placedStep(
  step: Step,
  { index, document, source }: { index: number } & Placing,
): Step {
  if (step.kind === "unknown") {
    return step;
  }
  const route =
    step.route === null
      ? null
      : {
          ...step.route,
          place: spotOrNull(source, routeSpot(document, index)),
        };
  const key = step.kind === "script" ? RUN_KEY : "skill";
  return {
    ...step,
    place: spotOrNull(source, nodeSpot(document, ["steps", index, key])),
    route,
  };
}

interface Placing {
  document: Document;
  source: Source;
}

function definitionOf(
  parsed: z.infer<typeof flowSchema>,
  { document, source }: Placing,
): FlowDefinition {
  const steps = (parsed.steps ?? []).map((step, index) =>
    placedStep(step, { index, document, source }),
  );
  return { ...parsed, steps };
}

function distance(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (const [row, letter] of [...from].entries()) {
    const current = [row + 1];
    for (const [column, other] of [...to].entries()) {
      current.push(
        Math.min(
          (previous[column + 1] ?? 0) + 1,
          (current[column] ?? 0) + 1,
          (previous[column] ?? 0) + (letter === other ? 0 : 1),
        ),
      );
    }
    previous = current;
  }
  return previous[to.length] ?? 0;
}

function closestKey(key: string, known: readonly string[]): string | null {
  let best: { key: string; distance: number } | null = null;
  for (const candidate of known) {
    const apart = distance(key, candidate);
    if (apart <= MAX_KEY_DISTANCE && (best === null || apart < best.distance)) {
      best = { key: candidate, distance: apart };
    }
  }
  return best?.key ?? null;
}

function sourceLines(text: string): string[] {
  const lines = text.split(/\r?\n/u);
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}

function placeOf(
  { text, lines }: Source,
  { at, column }: { at: Spot; column: boolean },
): ProblemPlace | null {
  const all = sourceLines(text);
  const { line, col } = lines.linePos(at.offset);
  if (line > all.length) {
    return null;
  }
  const end = at.end === null ? null : lines.linePos(at.end);
  const first = Math.max(1, line - EXCERPT_LINES_AROUND);
  const last = Math.min(all.length, line + EXCERPT_LINES_AROUND);
  const excerpt: SourceLine[] = all
    .slice(first - 1, last)
    .map((lineText, index) => {
      const number = first + index;
      if (number !== line) {
        return { number, text: lineText, mark: null };
      }
      const start = col - 1;
      const stop =
        end?.line === line && end.col - 1 > start
          ? end.col - 1
          : lineText.trimEnd().length;
      return {
        number,
        text: lineText,
        mark: stop > start ? { start, end: stop } : null,
      };
    });
  return { line, column: column ? col : null, excerpt };
}

function yamlProblem(error: YAMLError, source: Source): FlowProblem {
  const [first = ""] = error.message.split("\n");
  const cause = first
    .replace(/ at line \d+, column \d+:?$/u, "")
    .replace(/\.$/u, "");
  return {
    reason: YAML_NOT_VALID,
    cause:
      cause === "" ? null : `${cause.charAt(0).toLowerCase()}${cause.slice(1)}`,
    place: placeOf(source, {
      at: { offset: error.pos[0], end: null },
      column: true,
    }),
    step: null,
    files: null,
  };
}

function nodeSpot(document: Document, path: Path): Spot | null {
  const node: unknown = document.getIn(path, true);
  if (isNode(node) && node.range) {
    const [start, end] = node.range;
    return { offset: start, end };
  }
  return null;
}

function keySpot(
  document: Document,
  { path, key }: { path: Path; key: string },
): Spot | null {
  const map: unknown =
    path.length === 0 ? document.contents : document.getIn(path, true);
  if (!isMap(map)) {
    return null;
  }
  const pair = map.items.find(
    (item) => isScalar(item.key) && item.key.value === key,
  );
  const range = isScalar(pair?.key) ? pair.key.range : undefined;
  return range === undefined || range === null
    ? null
    : { offset: range[0], end: range[1] };
}

function spotOrNull(source: Source, spot: Spot | null): ProblemPlace | null {
  return spot === null ? null : placeOf(source, { at: spot, column: false });
}

function knownKeysAt(path: Path): readonly string[] {
  if (path.length === 0) {
    return FLOW_KEYS;
  }
  if (path[0] === "inputs") {
    return INPUT_KEYS;
  }
  return path.includes("outputs") ? OUTPUT_KEYS : STEP_KEYS;
}

function shapeProblem(
  error: z.ZodError,
  { document, source }: { document: Document; source: Source },
): FlowProblem {
  const [issue] = error.issues;
  const path = issue?.path ?? [];
  if (issue?.code === "unrecognized_keys") {
    const [key = ""] = issue.keys;
    const known = knownKeysAt(path);
    return {
      reason: FlowProblemVO.unknownKeyReason(key, closestKey(key, known)),
      cause: null,
      place: spotOrNull(source, keySpot(document, { path, key })),
      step: null,
      files: null,
    };
  }
  const step = path.at(-1);
  if (
    issue?.code === "custom" &&
    issue.params?.problem === NO_SKILL_PROBLEM &&
    typeof step === "number"
  ) {
    return {
      reason: FlowProblemVO.noSkillReason(step),
      cause: null,
      place: spotOrNull(source, nodeSpot(document, path)),
      step: null,
      files: null,
    };
  }
  const where = path.map(String).join(".");
  const message = issue?.message ?? "unknown error";
  return {
    reason:
      where === ""
        ? `The flow is not valid: ${message}.`
        : `The flow is not valid at ${where}: ${message}.`,
    cause: null,
    place: spotOrNull(source, nodeSpot(document, path)),
    step: null,
    files: null,
  };
}

export function flowFileOf(
  { name, file }: { name: string; file: string },
  text: string,
): FlowFile {
  const lines = new LineCounter();
  const document = parseDocument(text, { lineCounter: lines });
  const source = { text, lines };
  const [error] = document.errors;
  if (error !== undefined) {
    return {
      name,
      file,
      definition: null,
      problem: yamlProblem(error, source),
    };
  }
  const parsed = flowSchema.safeParse(document.toJS() ?? {});
  if (!parsed.success) {
    return {
      name,
      file,
      definition: null,
      problem: shapeProblem(parsed.error, { document, source }),
    };
  }
  const definition = definitionOf(parsed.data, { document, source });
  const problem = versionProblem(definition, (index) =>
    spotOrNull(source, routeSpot(document, index)),
  );
  return problem === null
    ? { name, file, definition, problem: null }
    : { name, file, definition: null, problem };
}
