import {
  TASK_LABELS_VARIABLE,
  TASK_VARIABLE,
} from "@repo/core/modules/tool/domain/services/tool-task-environment/tool-task-environment.domain-service";
import { TOOL_COMMAND } from "@repo/core/modules/tool/domain/services/tool-telling/tool-telling.domain-service";
import {
  KEY_REFUSED_CODE,
  SERVICE_DOWN_CODES,
  SINCE_VARIABLE,
} from "@repo/core/modules/tool/domain/tool/trigger-tool.catalog";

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

When it receives the notifications of Verdikt
  Put it in ~/.verdikt/tools and say notifier: true. Declare what it uses:
  title, text, event         what to send, as text
  choices                    { type: text, many: true }, the answers offered
  can_reply                  { type: switch }, a reply goes to the agent
  To bring an answer back, name the outputs choice and reply.
  Without choices or can_reply: send, then exit.
  With one: say in the message how to answer, wait with no time limit, then
  print { "choice": "..." } as it was offered, or { "reply": "..." }.
  A choice may come with a reply: it is the note of the answer.
  Verdikt stops it when the answer comes from elsewhere.

When what it finds starts an automation
  Say trigger: true, without confirm:. In ~/.verdikt/tools it is the user's own.
  In .verdikt/tools it is the repository's: it starts the automations of that
  repository only, and each person trusts it again when it changes.
  Verdikt runs it again and again, 60 seconds at most, with nobody to ask.
  Look for what changed since ${SINCE_VARIABLE}, an ISO time, and only read:
  Verdikt remembers what it saw. When it is not set, look at the last day.
  Print { "me": "...", "events": [...] }, 1 MiB at most, [] when there is none.
  me                         the id of the account the key belongs to
  An event holds:
  id                         names the change, not the thing it happened to
  title                      one line that says it
  at                         when, as an ISO time with its zone
  by                         who did it, { "id": "...", "name": "..." }
  id and title are required. An id is stable: the same change has the same
  one at each run, and the next change of the same thing has another. One that
  moves starts the same work twice.
  Name by under outputs:, and each other field an event holds.
  A value of an input is no secret: it is kept as it is typed, on the server of
  the organisation too. Ask for a key under secrets:.
  Exit with ${String(KEY_REFUSED_CODE)} when the key is refused, ${SERVICE_DOWN_CODES.join(" or ")} when the service is down.

Then run ${TOOL_COMMAND} check <tool> until it passes.`;
