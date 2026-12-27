import { closestWord } from "@repo/core/libs/spelling/closest-word";
import { keepSchema } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-foreach.schema";
import {
  readLabels,
  writtenLabelsSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-labels.schema";
import { versionProblem } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-route.schema";
import {
  NO_SKILL_PROBLEM,
  STEP_KEYS,
  STEP_KIND_KEYS,
  stepSchema,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-step.schema";
import { titleProblem } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-title.schema";
import {
  FULL_REASON,
  INPUT_KEYS,
  inputsSchema,
  OUTPUT_KEYS,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk-values.schema";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type { WrittenFlowLabel } from "@repo/core/modules/flow/domain/flow/flow-label.types";
import {
  EXCERPT_LINES_AROUND,
  YAML_NOT_VALID,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  FlowDefinition,
  FlowFile,
  FlowProblem,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FLOW_PERMISSIONS,
  FLOW_VERSIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  ProblemPlace,
  SourceLine,
  WrittenReference,
} from "@repo/core/modules/flow/domain/flow/problem-place.types";
import { REFERENCE } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import {
  type Document,
  isMap,
  isNode,
  isScalar,
  isSeq,
  LineCounter,
  parseDocument,
  visit,
  type YAMLError,
} from "yaml";
import { z } from "zod";

const flowSchema = z.strictObject({
  version: z
    .union(
      FLOW_VERSIONS.map((version) => z.literal(version)),
      "version: is 1 or 2",
    )
    .default(1),
  description: z.string().nullable().default(null),
  title: z.string().trim().nullable().default(null),
  labels: writtenLabelsSchema,
  inputs: inputsSchema,
  model: z.string().trim().min(1).nullable().default(null),
  effort: z.enum(SESSION_EFFORTS).nullable().default(null),
  permissions: z.enum(FLOW_PERMISSIONS).nullable().default(null),
  keep: keepSchema,
  task: z.boolean().default(true),
  "trust-tools": z.boolean().default(false),
  requires: z
    .array(z.string().trim().min(1, "a command of requires: is not empty"))
    .default([]),
  steps: z.array(stepSchema).nullable().default(null),
});

const LABELS_KEY = "labels";

const LABELS_IN_A_STEP =
  "A step has no labels: they are of the task. Write labels: at the top level of the flow, with ${{ steps.<id>.outputs.<key> }} for a value this step finds.";

export const FLOW_KEYS: readonly string[] = flowSchema.keyof().options;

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
    const spot = keySpot(document, { path: ["steps", index], key: step.type });
    return { ...step, place: spotOrNull(source, spot) };
  }
  const route =
    step.route === null
      ? null
      : {
          ...step.route,
          place: spotOrNull(source, routeSpot(document, index)),
        };
  const key = STEP_KIND_KEYS[step.kind];
  return {
    ...step,
    place: spotOrNull(source, nodeSpot(document, ["steps", index, key])),
    route,
  };
}

function referencesIn(
  index: number,
  { document, source }: Placing,
): WrittenReference[] {
  const step: unknown = document.getIn(["steps", index], true);
  if (!isNode(step)) {
    return [];
  }
  const found: WrittenReference[] = [];
  visit(step, {
    Scalar: (_key, { range }) => {
      if (!range) {
        return;
      }
      const [start, end] = range;
      for (const match of source.text.slice(start, end).matchAll(REFERENCE)) {
        const offset = start + match.index;
        const [written] = match;
        found.push({
          step: index,
          written,
          place: spotOrNull(source, { offset, end: offset + written.length }),
        });
      }
    },
  });
  return found;
}

interface Placing {
  document: Document;
  source: Source;
}

interface DefinitionPlacing extends Placing {
  labels: WrittenFlowLabel[];
}

function definitionOf(
  { task, "trust-tools": trusts, ...parsed }: z.infer<typeof flowSchema>,
  { document, source, labels }: DefinitionPlacing,
): FlowDefinition {
  const steps = (parsed.steps ?? []).map((step, index) =>
    placedStep(step, { index, document, source }),
  );
  const references = steps.flatMap((_step, index) =>
    referencesIn(index, { document, source }),
  );
  const placeAt = (path: Path): ProblemPlace | null =>
    spotOrNull(source, nodeSpot(document, path));
  return {
    ...parsed,
    labels,
    onCheckout: !task,
    trustTools: trusts ? { text: source.text } : null,
    steps,
    places: {
      steps: placeAt(["steps"]),
      ids: steps.map((_step, index) => placeAt(["steps", index, "id"])),
      references,
    },
  };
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

function openQuoteAt(document: Document, offset: number): number | null {
  let start: number | null = null;
  visit(document, {
    Scalar: (_key, { type, range }) => {
      const quoted = type === "QUOTE_DOUBLE" || type === "QUOTE_SINGLE";
      if (quoted && range?.[1] === offset) {
        [start] = range;
      }
    },
  });
  return start;
}

function yamlProblem(
  error: YAMLError,
  { document, source }: Placing,
): FlowProblem {
  const [first = ""] = error.message.split("\n");
  const cause = first
    .replace(/ at line \d+, column \d+:?$/u, "")
    .replace(/\.$/u, "");
  return {
    reason: YAML_NOT_VALID,
    cause:
      cause === "" ? null : `${cause.charAt(0).toLowerCase()}${cause.slice(1)}`,
    place: placeOf(source, {
      at: {
        offset:
          openQuoteAt(document, error.pos[0]) ??
          Math.min(error.pos[0], source.text.trimEnd().length),
        end: null,
      },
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

function fullReasonOf(issue: z.core.$ZodIssueCustom): string | null {
  const reason: unknown = issue.params?.reason;
  return issue.params?.problem === FULL_REASON && typeof reason === "string"
    ? reason
    : null;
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
    const isOfFlow = path[0] === "steps" && key === LABELS_KEY;
    return {
      reason: isOfFlow
        ? LABELS_IN_A_STEP
        : FlowProblemVO.unknownKeyReason(key, closestWord(key, known)),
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
  const reason = issue?.code === "custom" ? fullReasonOf(issue) : null;
  if (reason !== null) {
    return {
      reason,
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
      problem: yamlProblem(error, { document, source }),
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
  const labels = readLabels(parsed.data.labels, {
    inputs: parsed.data.inputs,
    placeOf: (key) =>
      spotOrNull(source, keySpot(document, { path: ["labels"], key })),
  });
  if (labels.kind === "refused") {
    return { name, file, definition: null, problem: labels.problem };
  }
  const definition = definitionOf(parsed.data, {
    document,
    source,
    labels: labels.labels,
  });
  const problem =
    titleProblem(definition, () =>
      spotOrNull(source, nodeSpot(document, ["title"])),
    ) ??
    versionProblem(definition, (index) =>
      spotOrNull(source, routeSpot(document, index)),
    );
  return problem === null
    ? { name, file, definition, problem: null }
    : { name, file, definition: null, problem };
}

export function stepTextsOf(text: string): string[] {
  const document = parseDocument(text);
  const steps: unknown =
    document.errors.length > 0 ? null : document.get("steps", true);
  if (!isSeq(steps)) {
    return [];
  }
  return steps.items.flatMap((item) => {
    if (!isNode(item) || !item.range) {
      return [];
    }
    const [start, end] = item.range;
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    return [text.slice(lineStart, end).trimEnd()];
  });
}
