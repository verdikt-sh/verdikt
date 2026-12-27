import { Injectable } from "@nestjs/common";
import { closestWord } from "@repo/core/libs/spelling/closest-word";
import { hasShebang } from "@repo/core/libs/text/shebang";
import {
  type HeaderProblem,
  TOOL_KEYS,
  type ToolKey,
} from "@repo/core/modules/tool/domain/tool/tool.types";

export interface ToolComment {
  description: string | null;
  yaml: string;
  problems: HeaderProblem[];
}

interface CommentLine {
  number: number;
  indent: number;
  text: string;
}

interface Block {
  indent: number;
  kept: boolean;
}

type Meaning =
  | { kind: "key" }
  | { kind: "wrong"; reason: string }
  | { kind: "sentence" };

const COMMENT = /^(?:#+|\/\/+)[ \t]?(?<text>.*)$/u;
const KEY = /^(?<key>[A-Za-z][\w-]*)\s*:(?<value>.*)$/u;
const ASSIGNED = /^(?<key>[a-z]+)\s*=\s*(?<value>\S.*)$/u;
const SAID_CONFIRM = /^confirm\s+(?<value>true|once|yes|always)$/iu;
const SEVERAL_WORDS = /^\s+[A-Za-z][^\s[\]{},:]*\s+\S/u;
const SENTENCE = /^.*?[.!?](?=\s+\p{Lu}|\s*$)/su;
const TOOLING =
  /^(?:-\*-|@ts-|\/\/\/|eslint-|frozen_string_literal:|mypy:|noqa|pylint:|ruff:|shellcheck |vim?:|SPDX-)/u;
const METADATA_START = /^\/\/\/ \S+$/u;
const METADATA_END = "///";
const DOCSTRING = /^[a-zA-Z]?(?<quotes>"""|''')/u;
const CONFIRM_VALUE = String.raw`confirm\s*:\s*(?:true|once|yes|always)\b[\s*/]*$`;
const LOST_CONFIRM = new RegExp(
  String.raw`^\s*(?:#+|\/\/+|\/?\*+)\s*${CONFIRM_VALUE}`,
  "iu",
);
const BARE_CONFIRM = new RegExp(String.raw`^\s*${CONFIRM_VALUE}`, "iu");
const LOST_REASON =
  "`confirm:` goes in the first comment of the file, written with # or //.";

function isToolKey(word: string): word is ToolKey {
  return TOOL_KEYS.some((key) => key === word);
}

function meantKey(word: string): ToolKey | null {
  const lower = word.toLowerCase();
  const near =
    TOOL_KEYS.find((key) => lower.startsWith(key.replace(/s$/u, ""))) ??
    closestWord(lower, TOOL_KEYS);
  return near !== null && isToolKey(near) ? near : null;
}

function wrong(reason: string): Meaning {
  return { kind: "wrong", reason };
}

@Injectable()
export class ToolCommentDomainService {
  public read(source: string): ToolComment {
    const lines = source.replace(/^\uFEFF/u, "").split(/\r?\n/u);
    const { comment, end } = this.commentOf(lines);
    const yaml = Array.from({ length: end }, () => "");
    const problems: HeaderProblem[] = [];
    const sentences: string[] = [];
    let block: Block | null = null;
    let isDescribed = false;
    for (const line of comment) {
      if (block !== null && this.isInside(line, block)) {
        if (block.kept) {
          yaml[line.number - 1] = this.dedented(line, block);
        }
        continue;
      }
      block = null;
      const meaning = this.meaningOf(line.text);
      if (meaning.kind === "sentence") {
        isDescribed ||= line.text === "" && sentences.length > 0;
        if (!isDescribed && line.text !== "") {
          sentences.push(line.text);
        }
        continue;
      }
      isDescribed ||= sentences.length > 0;
      block = { indent: line.indent, kept: meaning.kind === "key" };
      if (meaning.kind === "key") {
        yaml[line.number - 1] = line.text;
      } else {
        problems.push({ reason: meaning.reason, line: line.number });
      }
    }
    const lost = this.lostConfirm(lines, end);
    return {
      description: this.firstSentence(sentences.join(" ")),
      yaml: yaml.join("\n"),
      problems: lost === null ? problems : [...problems, lost],
    };
  }

  private commentOf(lines: readonly string[]): {
    comment: CommentLine[];
    end: number;
  } {
    const comment: CommentLine[] = [];
    let inMetadata = false;
    for (const [index, line] of lines.entries()) {
      if (index === 0 && hasShebang(line)) {
        continue;
      }
      const written =
        line.trim() === "" ? "" : (COMMENT.exec(line)?.groups?.text ?? null);
      if (written === null) {
        return { comment, end: index };
      }
      const text = written.trim();
      if (inMetadata || METADATA_START.test(text)) {
        inMetadata = text !== METADATA_END;
      } else if (!TOOLING.test(text)) {
        comment.push({
          number: index + 1,
          indent: written.length - written.trimStart().length,
          text,
        });
      }
    }
    return { comment, end: lines.length };
  }

  private isInside({ indent, text }: CommentLine, block: Block): boolean {
    return (
      text === "" ||
      indent > block.indent ||
      (indent === block.indent && text.startsWith("- "))
    );
  }

  private dedented({ indent, text }: CommentLine, block: Block): string {
    return text === "" ? "" : `${" ".repeat(indent - block.indent)}${text}`;
  }

  private meaningOf(text: string): Meaning {
    const said = SAID_CONFIRM.exec(text)?.groups?.value ?? null;
    if (said !== null) {
      return wrong(`Write it as \`confirm: ${said}\`.`);
    }
    const assigned = ASSIGNED.exec(text)?.groups ?? null;
    if (assigned !== null && isToolKey(assigned.key ?? "")) {
      return wrong(
        `Write it as \`${assigned.key ?? ""}: ${assigned.value ?? ""}\`.`,
      );
    }
    const written = KEY.exec(text)?.groups ?? null;
    if (written === null) {
      return { kind: "sentence" };
    }
    return this.keyMeaning(written.key ?? "", written.value ?? "");
  }

  private keyMeaning(key: string, value: string): Meaning {
    if (isToolKey(key)) {
      return value === "" || /^\s/u.test(value)
        ? { kind: "key" }
        : wrong(`Put a space after \`${key}:\`.`);
    }
    const meant = meantKey(key);
    return meant === null || (meant !== "confirm" && SEVERAL_WORDS.test(value))
      ? { kind: "sentence" }
      : wrong(`Unknown key \`${key}\`. Did you mean \`${meant}\`?`);
  }

  private firstSentence(text: string): string | null {
    return text === "" ? null : (SENTENCE.exec(text)?.[0] ?? text);
  }

  private lostConfirm(
    lines: readonly string[],
    start: number,
  ): HeaderProblem | null {
    const code = lines.slice(start);
    const quotes = DOCSTRING.exec(code[0] ?? "")?.groups?.quotes ?? null;
    const closing =
      quotes === null
        ? 0
        : code.findIndex((line, index) => index > 0 && line.includes(quotes));
    const found = code.findIndex(
      (line, index) =>
        LOST_CONFIRM.test(line) || (index < closing && BARE_CONFIRM.test(line)),
    );
    return found === -1
      ? null
      : { reason: LOST_REASON, line: start + found + 1 };
  }
}
