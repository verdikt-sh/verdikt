import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type {
  FlowDefinition,
  FlowDocumentEdit,
  FlowFile,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  FLOW_PERMISSIONS,
  TRANSITIONS,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { SESSION_EFFORTS } from "@repo/core/modules/session/session.service";
import {
  type Document,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";
import { z } from "zod";

const skillStepSchema = z.object({
  skill: z.string().trim().min(1),
  transition: z.enum(TRANSITIONS).default("waits"),
  model: z.string().trim().min(1).nullable().default(null),
  effort: z.enum(SESSION_EFFORTS).nullable().default(null),
});

const stepSchema = z
  .record(z.string(), z.unknown())
  .transform((raw, context): Step => {
    if (!("skill" in raw)) {
      return { kind: "unknown", type: Object.keys(raw)[0] ?? "empty" };
    }
    const { then: transition, ...rest } = raw;
    const parsed = skillStepSchema.safeParse({ ...rest, transition });
    if (!parsed.success) {
      context.addIssue({
        code: "custom",
        message: parsed.error.issues[0]?.message ?? "invalid step",
        path: (parsed.error.issues[0]?.path ?? []).map((key) =>
          key === "transition" ? "then" : key,
        ),
      });
      return z.NEVER;
    }
    return { kind: "skill", ...parsed.data };
  });

const flowSchema = z.object({
  description: z.string().nullable().default(null),
  model: z.string().trim().min(1).nullable().default(null),
  effort: z.enum(SESSION_EFFORTS).nullable().default(null),
  permissions: z.enum(FLOW_PERMISSIONS).nullable().default(null),
  steps: z.array(stepSchema).nullable().default(null),
});

function definitionOf(parsed: z.infer<typeof flowSchema>): FlowDefinition {
  return { ...parsed, steps: parsed.steps ?? [] };
}

function problemOf(error: z.ZodError): string {
  const [issue] = error.issues;
  const where = issue?.path.join(".") ?? "";
  return where === ""
    ? `The flow is not valid: ${issue?.message ?? "unknown error"}.`
    : `The flow is not valid at ${where}: ${issue?.message ?? "unknown error"}.`;
}

export function flowFileOf(name: string, text: string): FlowFile {
  const document = parseDocument(text);
  if (document.errors.length > 0) {
    return { name, definition: null, problem: "The YAML is not valid." };
  }
  const parsed = flowSchema.safeParse(document.toJS() ?? {});
  return parsed.success
    ? { name, definition: definitionOf(parsed.data), problem: null }
    : { name, definition: null, problem: problemOf(parsed.error) };
}

const STEPS = "steps";

const THEN = "then";

function refused(
  message: string,
  metadata: Record<string, unknown> = {},
): ArgumentInvalidException {
  return new ArgumentInvalidException(message, { metadata });
}

function rootOf(document: Document): YAMLMap {
  document.contents ??= document.createNode({});
  if (!isMap(document.contents)) {
    throw refused("the flow file does not hold a map");
  }
  return document.contents;
}

interface Target {
  document: Document;
  map: YAMLMap;
}

function put(
  { document, map }: Target,
  [key, value]: [string, string | null],
): void {
  if (value === null) {
    map.delete(key);
    return;
  }
  const node = map.get(key, true);
  if (isScalar(node)) {
    node.value = value;
    return;
  }
  if (map.has(key)) {
    map.set(key, value);
    return;
  }
  const before = map.items.findIndex(
    (pair) => isScalar(pair.key) && pair.key.value === STEPS,
  );
  const pair = document.createPair(key, value);
  if (before === -1) {
    map.items.push(pair);
    return;
  }
  map.items.splice(before, 0, pair);
}

function stepsOf(document: Document, root: YAMLMap): YAMLSeq {
  const steps = root.get(STEPS, true);
  if (isSeq(steps)) {
    return steps;
  }
  if (steps !== undefined && !(isScalar(steps) && steps.value === null)) {
    throw refused("the steps of the flow are not a list");
  }
  const made = document.createNode([]);
  root.set(STEPS, made);
  return made;
}

function stepAt(document: Document, index: number): YAMLMap {
  const step = stepsOf(document, rootOf(document)).get(index, true);
  if (!isMap(step)) {
    throw refused("the flow has no step at this place", { index });
  }
  return step;
}

function applied(document: Document, edit: FlowDocumentEdit): void {
  const root = rootOf(document);
  switch (edit.kind) {
    case "describe": {
      put({ document, map: root }, ["description", edit.description]);
      return;
    }
    case "setDefaults": {
      for (const [key, value] of Object.entries(edit.defaults)) {
        if (value !== undefined) {
          put({ document, map: root }, [key, value]);
        }
      }
      return;
    }
    case "addStep": {
      stepsOf(document, root).add(document.createNode({ skill: edit.skill }));
      return;
    }
    case "setStep": {
      const step = stepAt(document, edit.index);
      put({ document, map: step }, ["model", edit.model]);
      put({ document, map: step }, ["effort", edit.effort]);
      return;
    }
    case "removeStep": {
      stepAt(document, edit.index);
      stepsOf(document, root).delete(edit.index);
      return;
    }
    case "setTransition": {
      put({ document, map: stepAt(document, edit.index) }, [
        THEN,
        edit.transition === "waits" ? null : edit.transition,
      ]);
    }
  }
}

export function editedText(text: string, edit: FlowDocumentEdit): string {
  const document = parseDocument(text);
  if (document.errors.length > 0) {
    throw refused("the flow file is not valid YAML");
  }
  applied(document, edit);
  return document.toString();
}
