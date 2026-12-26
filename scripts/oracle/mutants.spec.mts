import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { applyMutant, mutantsOf } from "./mutants.mts";

function mutated(text: string): string[] {
  return mutantsOf("probe.ts", text).map((mutant) => applyMutant(text, mutant));
}

describe("mutantsOf", () => {
  test("swaps a comparison for its neighbours", () => {
    const text = "export function f(a: number): boolean { return a >= 1; }";

    assert.ok(mutated(text).includes(text.replace(">=", ">")));
    assert.ok(mutated(text).includes(text.replace(">=", "<")));
  });

  test("forces each condition true and false", () => {
    const text =
      "export function f(a: boolean): number { if (a) { return 1; } return 2; }";

    assert.ok(mutated(text).includes(text.replace("if (a)", "if (true)")));
    assert.ok(mutated(text).includes(text.replace("if (a)", "if (false)")));
  });

  test("removes a statement of a block and empties a body", () => {
    const text = "export function f(list: number[]): void { list.push(1); }";

    assert.ok(mutated(text).includes(text.replace("list.push(1);", ";")));
    assert.ok(mutated(text).includes(text.replace("{ list.push(1); }", "{}")));
  });

  test("drops a nullish fallback and an optional chain", () => {
    const text =
      "export function f(a: { b: string } | null): string | null { return a?.b ?? null; }";

    assert.ok(mutated(text).includes(text.replace("a?.b ?? null", "a?.b")));
    assert.ok(mutated(text).includes(text.replace("a?.b", "a.b")));
  });

  test("changes a string held by a property, never the property's name", () => {
    const text = 'export const run = { "step": "worktree", documents: null };';

    assert.ok(mutated(text).includes(text.replace('"worktree"', '""')));
    assert.ok(!mutated(text).includes(text.replace('"step"', '""')));
    assert.ok(
      mutated(text).includes(
        text.replace("documents: null", "documents: undefined"),
      ),
    );
  });

  test("drops a string call and swaps a quantified one", () => {
    const text =
      "export function f(a: string[]): boolean { return a.some((b) => b.trim() === a[0]); }";

    assert.ok(mutated(text).includes(text.replace("b.trim()", "b")));
    assert.ok(mutated(text).includes(text.replace("a.some", "a.every")));
  });

  test("loosens a regular expression, and keeps it valid", () => {
    const text = "export const line = /^a+$/u;";

    assert.deepEqual(mutated(text), [
      text.replace("/^a+$/u", "/a+$/u"),
      text.replace("/^a+$/u", "/^a+/u"),
      text.replace("/^a+$/u", "/^a*$/u"),
    ]);
  });

  test("leaves types, imports and interfaces alone", () => {
    const text = [
      'import type { X } from "./x";',
      "export interface Y { a: 1 | 2; }",
      "export type Z = X extends true ? 1 : 0;",
    ].join("\n");

    assert.deepEqual(mutantsOf("probe.ts", text), []);
  });

  test("numbers its mutants by their place in the file", () => {
    const text = "export const a = 1 + 2;";

    assert.deepEqual(
      mutantsOf("probe.ts", text).map((mutant) => [
        mutant.id,
        mutant.line,
        mutant.column,
      ]),
      [
        [1, 1, 18],
        [2, 1, 20],
        [3, 1, 22],
      ],
    );
  });
});
