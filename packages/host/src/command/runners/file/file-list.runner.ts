import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { afterEachChange } from "@repo/host/command/command-watch";

export class FileListRunner implements CommandRunner<"file list"> {
  public async plan({
    shared,
    at: { host, names, signal },
  }: RunnerInput<"file list">): Promise<CommandPlan> {
    const { id: taskId } =
      shared.task === null
        ? await names.own("task")
        : await names.find("task", shared.task);
    const read = async (): Promise<CommandOutput> => {
      const { files, truncated } = await host.document.listFiles({ taskId });
      return {
        data: { files, truncated },
        text:
          files.length === 0
            ? "No file."
            : [
                ...files,
                ...(truncated ? ["More files are not listed."] : []),
              ].join("\n"),
      };
    };
    if (!shared.watch) {
      return { kind: "show", output: await read() };
    }
    const change = await host.document.watchFiles(
      { taskId, after: 0 },
      { signal },
    );
    return {
      kind: "watch",
      pieces: afterEachChange({ changes: [change], read }),
    };
  }
}
