import { posix } from "node:path";

import { Injectable } from "@nestjs/common";
import type { ToolHelper } from "@repo/core/modules/tool/domain/tool/tool.types";

interface MentionedInput {
  script: { path: string; content: string };
  helpers: readonly ToolHelper[];
  folders: readonly string[];
}

type FilesByName = Map<string, ToolHelper[]>;

const WORD = /[\p{L}\p{M}\p{N}_]+/gu;
const HYPHENATED = /[\p{L}\p{M}\p{N}_]+(?:-[\p{L}\p{M}\p{N}_]+)+/gu;
const HELPER_START = "_";
const PACKAGE_START = "__init__.";
const ROOT = ".";

@Injectable()
export class ToolNeighbourDomainService {
  public among(
    files: readonly ToolHelper[],
  ): (input: MentionedInput) => ToolHelper[] {
    const byFolder = this.byFolder(files);
    const known = new Map<string, ReadonlySet<string>>();
    const wordsIn = ({ path, read }: ToolHelper): ReadonlySet<string> => {
      const words =
        known.get(path) ??
        this.wordsOf(read.kind === "text" ? read.content : "");
      known.set(path, words);
      return words;
    };
    return ({ script, helpers, folders }) => {
      let left = folders.flatMap((folder) => [...(byFolder.get(folder) ?? [])]);
      if (left.length === 0) {
        return [];
      }
      const taken = new Set([script.path, ...helpers.map(({ path }) => path)]);
      const found: ToolHelper[] = [];
      let texts = [this.wordsOf(script.content), ...helpers.map(wordsIn)];
      while (texts.length > 0) {
        const { yes = [], no = [] } = Object.groupBy(left, ([name]) =>
          this.isIn(texts, name) ? "yes" : "no",
        );
        const added = [...new Set(yes.flatMap(([, named]) => named))].filter(
          ({ path }) => !taken.has(path),
        );
        for (const { path } of added) {
          taken.add(path);
        }
        found.push(...added);
        left = no;
        texts = added.map(wordsIn);
      }
      return found;
    };
  }

  private byFolder(files: readonly ToolHelper[]): Map<string, FilesByName> {
    const byFolder = new Map<string, FilesByName>();
    const add = (
      at: string,
      { name, file }: { name: string; file: ToolHelper },
    ) => {
      const folder = posix.dirname(at);
      const names = byFolder.get(folder) ?? new Map<string, ToolHelper[]>();
      byFolder.set(folder, names);
      const named = names.get(name) ?? [];
      names.set(name, named);
      named.push(file);
    };
    const packages = new Set(
      files
        .filter(({ path }) => posix.basename(path).startsWith(PACKAGE_START))
        .map(({ path }) => posix.dirname(path)),
    );
    for (const file of files) {
      const { path } = file;
      if (!posix.basename(path).startsWith(HELPER_START)) {
        add(path, { name: this.nameOf(path), file });
      }
      for (
        let folder = posix.dirname(path);
        folder !== ROOT;
        folder = posix.dirname(folder)
      ) {
        if (packages.has(folder)) {
          add(folder, { name: posix.basename(folder), file });
        }
      }
    }
    return byFolder;
  }

  private nameOf(path: string): string {
    const base = posix.basename(path);
    const dot = base.indexOf(".", 1);
    return dot === -1 ? base : base.slice(0, dot);
  }

  private wordsOf(text: string): ReadonlySet<string> {
    const composed = text.normalize("NFC");
    return new Set([
      ...(composed.match(WORD) ?? []),
      ...(composed.match(HYPHENATED) ?? []),
    ]);
  }

  private isIn(texts: readonly ReadonlySet<string>[], name: string): boolean {
    const composed = name.normalize("NFC");
    const parts = composed.match(HYPHENATED) ?? composed.match(WORD) ?? [];
    return parts.every((part) => texts.some((words) => words.has(part)));
  }
}
