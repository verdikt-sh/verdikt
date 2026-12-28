import {
  TASK_LABELS_VARIABLE,
  TASK_VARIABLE,
} from "@repo/core/modules/tool/domain/services/tool-task-environment/tool-task-environment.domain-service";
import { TOOL_COMMAND } from "@repo/core/modules/tool/domain/services/tool-telling/tool-telling.domain-service";

export const TOOL_GUIDE = `A tool is one script in .verdikt/tools/<folder>/. Its path is its name.

Before you write one
  Run ${TOOL_COMMAND} list. Improve a close tool instead of adding one.
  Read the tools of its folder, and reuse their _ files.

Write it
  Use the language of the repository. Do one thing.
  Start with a comment: a sentence, then inputs:, outputs:, secrets:.
  Read options as --name value. Print JSON, and logs on stderr.
  For a task it gets ${TASK_VARIABLE} and ${TASK_LABELS_VARIABLE}, a JSON object.
  When it fails, say why and exit with a code other than 0.
  Never write a key in the file: name it under secrets:.
  Prefer the API of the project to its database.

When it must ask a person
  confirm: true   it writes, deletes, sends or publishes
  confirm: once   it only reads, but each call costs money

Then run ${TOOL_COMMAND} check <tool> until it passes.`;
