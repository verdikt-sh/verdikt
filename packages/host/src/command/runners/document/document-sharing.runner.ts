import {
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { table } from "@repo/host/command/command-text";

const MEGABYTE = 1024 * 1024;

export class DocumentSharingRunner implements CommandRunner<"document sharing"> {
  public async plan({
    shared,
    at: { host, names },
  }: RunnerInput<"document sharing">): Promise<CommandPlan> {
    const { id: taskId } =
      shared.task === null
        ? await names.own("task")
        : await names.find("task", shared.task);
    const [read, { tasks }] = await Promise.all([
      host.document.sharing({ taskId }),
      host.task.list(),
    ]);
    const personal =
      (tasks.find(({ id }) => id === taskId)?.orgId ?? null) === null;
    return show(
      { personal, items: read.items },
      personal
        ? "This task is personal: none of its documents is shared."
        : table(read.items, {
            none: "Its organization gets every document of this task.",
            columns: [
              { head: "document", cell: ({ name }) => name },
              {
                head: "not shared because",
                cell: ({ notShared, kind, maxBytes }) =>
                  notShared === "size"
                    ? `it is over ${String(Math.floor(maxBytes / MEGABYTE))} MB`
                    : `a file of this kind (${kind}) is not shared`,
              },
            ],
          }),
    );
  }
}
