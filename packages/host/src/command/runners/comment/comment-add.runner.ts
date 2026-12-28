import {
  type CommandPlan,
  type CommandRunner,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { CommentNames } from "@repo/host/command/comment-names";
import { Passage } from "@repo/host/command/passage";

const PLACED = /^(.+?)(?::|#L)(\d+)$/u;
const SEVERAL_LINES = /^(.+?)(?::|#L)(\d+)-L?\d+$/u;
const HELP = "verdikt help comment add";

function lineGiven(text: string): number {
  const line = Number(text);
  if (!Number.isInteger(line) || line < 1) {
    throw mistyped("--line takes the number of a line, from 1.", HELP);
  }
  return line;
}

export class CommentAddRunner implements CommandRunner<"comment add"> {
  public async plan({
    words,
    options,
    shared,
    at,
  }: RunnerInput<"comment add">): Promise<CommandPlan> {
    const names = new CommentNames(at);
    const task = await names.task(shared.task);
    const [, among = null, first = ""] =
      SEVERAL_LINES.exec(words.document) ?? [];
    if (among !== null) {
      throw mistyped(
        `A comment is on one line, or on the words of --quote. Name one line: "${among}:${first}".`,
        HELP,
      );
    }
    const [, name = words.document, lineSaid = null] =
      PLACED.exec(words.document) ?? [];
    if (lineSaid !== null && options.line !== null) {
      throw mistyped(
        "Say the line once: with --line, or after the name.",
        HELP,
      );
    }
    const line = options.line ?? lineSaid;
    const document = await names.document(task, name);
    const passage = new Passage(await names.content(document));
    const id = at.mint();
    const commentId = at.mint();
    return {
      kind: "do",
      calls: [
        planned("comment.createThread", {
          input: {
            id,
            taskId: document.task.id,
            path: document.path,
            anchor: passage.anchor({
              quote: options.quote,
              line: line === null ? null : lineGiven(line),
            }),
            comment: { id: commentId, body: words.text },
          },
          about: {
            title: document.name,
            id: commentId,
            detail: words.text,
          },
        }),
      ],
    };
  }
}
