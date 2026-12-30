import { getEventIteratorSchemaDetails } from "@orpc/contract";
import { UNMARKED_LISTS } from "@repo/host/command/unmarked-lists";
import { hostContract } from "@repo/sdk";
import { describe, expect, it } from "vitest";

const MARKERS = ["orgId", "taskId", "task"];
const WRAPPERS = new Set([
  "optional",
  "nullable",
  "default",
  "prefault",
  "readonly",
  "catch",
  "nonoptional",
]);

interface SchemaDef {
  readonly type: string;
  readonly [field: string]: unknown;
}

function defOf(schema: unknown): SchemaDef | null {
  const zod: unknown = Reflect.get(Object(schema), "_zod");
  const def: unknown = Reflect.get(Object(zod), "def");
  return typeof def === "object" && def !== null && "type" in def
    ? (def as SchemaDef)
    : null;
}

function innerOf(def: SchemaDef): unknown[] {
  if (WRAPPERS.has(def.type)) {
    return [def.innerType];
  }
  switch (def.type) {
    case "pipe":
      return [defOf(def.out)?.type === "transform" ? def.in : def.out];
    case "lazy":
      return [(def.getter as () => unknown)()];
    case "union":
      return def.options as unknown[];
    case "intersection":
      return [def.left, def.right];
    default:
      return [];
  }
}

function shapesOf(schema: unknown, depth = 0): Record<string, unknown>[] {
  const def = defOf(schema);
  if (def === null || depth > 20) {
    return [];
  }
  if (def.type === "object") {
    return [def.shape as Record<string, unknown>];
  }
  return innerOf(def).flatMap((inner) => shapesOf(inner, depth + 1));
}

function marked(shape: Record<string, unknown>): boolean {
  return MARKERS.some((marker) => marker in shape);
}

interface Around {
  readonly placed: boolean;
  readonly depth: number;
}

function hasUnmarkedList(schema: unknown, { placed, depth }: Around): boolean {
  const def = defOf(schema);
  if (def === null || depth > 30) {
    return false;
  }
  const deeper = (inner: unknown, inPlace = placed): boolean =>
    hasUnmarkedList(inner, { placed: inPlace, depth: depth + 1 });
  const inShape = (shape: Record<string, unknown>): boolean =>
    Object.values(shape).some((inner) =>
      deeper(inner, placed || marked(shape)),
    );
  switch (def.type) {
    case "array": {
      const shapes = shapesOf(def.element);
      return shapes.length === 0
        ? deeper(def.element)
        : shapes.some((shape) => (!placed && !marked(shape)) || inShape(shape));
    }
    case "object":
      return inShape(def.shape as Record<string, unknown>);
    case "record":
      return deeper(def.valueType);
    case "tuple":
      return (def.items as unknown[]).some((item) => deeper(item));
    default:
      return innerOf(def).some((inner) => deeper(inner));
  }
}

function outputOf(procedure: unknown): unknown {
  const orpc: unknown = Reflect.get(Object(procedure), "~orpc");
  const output: unknown = Reflect.get(Object(orpc), "outputSchema");
  return getEventIteratorSchemaDetails(output as never)?.yields ?? output;
}

function proceduresWithUnmarkedLists(): string[] {
  return Object.entries(hostContract).flatMap(([table, procedures]) =>
    Object.entries(procedures).flatMap(([key, procedure]) =>
      hasUnmarkedList(outputOf(procedure), { placed: false, depth: 0 })
        ? [`${table}.${key}`]
        : [],
    ),
  );
}

describe("the lists whose items name no space", () => {
  it("declares every procedure whose answer holds one, and no other", () => {
    const found = proceduresWithUnmarkedLists();

    expect(found.filter((path) => !UNMARKED_LISTS.has(path))).toEqual([]);
    expect(
      [...UNMARKED_LISTS.keys()].filter((path) => !found.includes(path)),
    ).toEqual([]);
  });
});
