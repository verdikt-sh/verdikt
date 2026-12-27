import { Injectable } from "@nestjs/common";
import type { ToolGiven } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolInput } from "@repo/core/modules/tool/domain/tool/tool.types";

export type AskedToolCommand =
  | { kind: "help" }
  | { kind: "list"; within: string[] }
  | { kind: "show"; name: string }
  | { kind: "run"; name: string; words: string[] }
  | { kind: "wait"; callId: string }
  | { kind: "check"; name: string | null }
  | { kind: "guide" }
  | { kind: "unreadable" };

export type ReadToolWords =
  | { given: ToolGiven; problem: null }
  | { given: null; problem: string };

interface Option {
  name: string;
  value: string | null;
}

const OPTION = /^--(?<name>[^=]+)(?:=(?<value>[\s\S]*))?$/u;
const OPTION_START = "--";
const ON = "true";
const SWITCH_VALUES: ReadonlySet<string> = new Set([ON, "false"]);
const HELP: ReadonlySet<string> = new Set(["help", "--help", "-h"]);

@Injectable()
export class ToolCommandDomainService {
  public read([verb = "help", ...rest]: readonly string[]): AskedToolCommand {
    const [name = null] = rest;
    if (HELP.has(verb)) {
      return { kind: "help" };
    }
    if (verb === "list") {
      return {
        kind: "list",
        within: rest.map((folder) => folder.replace(/\/+$/u, "")),
      };
    }
    if (verb === "run" && name !== null) {
      return { kind: "run", name, words: rest.slice(1) };
    }
    if (verb === "guide" && name === null) {
      return { kind: "guide" };
    }
    if (rest.length > 1) {
      return { kind: "unreadable" };
    }
    if (verb === "check") {
      return { kind: "check", name };
    }
    if (verb === "show" && name !== null) {
      return { kind: "show", name };
    }
    return verb === "wait" && name !== null
      ? { kind: "wait", callId: name }
      : { kind: "unreadable" };
  }

  public givenOf(
    inputs: readonly Pick<ToolInput, "name" | "type">[],
    words: readonly string[],
  ): ReadToolWords {
    if (inputs.length === 0) {
      return { given: { values: {}, arguments: [...words] }, problem: null };
    }
    const types = new Map(inputs.map(({ name, type }) => [name, type]));
    const values = new Map<string, string[]>();
    const loose: string[] = [];
    for (let at = 0; at < words.length; at += 1) {
      const word = words[at] ?? "";
      const option = this.optionOf(word);
      if (option === null) {
        loose.push(word);
        continue;
      }
      const taken = this.takenBy(option, {
        isSwitch: types.get(option.name) === "switch",
        next: words[at + 1] ?? null,
      });
      if (taken.value === null) {
        return { given: null, problem: `--${option.name} needs a value.` };
      }
      values.set(option.name, [
        ...(values.get(option.name) ?? []),
        taken.value,
      ]);
      at += taken.usesNext ? 1 : 0;
    }
    return {
      given: { values: Object.fromEntries(values), arguments: loose },
      problem: null,
    };
  }

  private optionOf(word: string): Option | null {
    const { name = null, value = null } = OPTION.exec(word)?.groups ?? {};
    return name === null ? null : { name, value };
  }

  private takenBy(
    { value }: Option,
    { isSwitch, next }: { isSwitch: boolean; next: string | null },
  ): { value: string | null; usesNext: boolean } {
    if (value !== null) {
      return { value, usesNext: false };
    }
    if (isSwitch) {
      return next !== null && SWITCH_VALUES.has(next)
        ? { value: next, usesNext: true }
        : { value: ON, usesNext: false };
    }
    return next === null || next.startsWith(OPTION_START)
      ? { value: null, usesNext: false }
      : { value: next, usesNext: true };
  }
}
