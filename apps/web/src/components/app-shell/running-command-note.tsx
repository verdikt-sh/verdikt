import { Fragment } from "react";

import { useForegroundCommands } from "~/api/terminal.queries";

function joinOf(index: number, count: number): string {
  if (index === 0) return "";
  return index === count - 1 ? " and " : ", ";
}

export function RunningCommandNote({ taskId }: { taskId: string }) {
  const commands = useForegroundCommands(taskId);
  if (commands.length === 0) return null;
  return (
    <p
      role="status"
      className="max-h-30 overflow-y-auto wrap-anywhere text-warning"
    >
      {commands.map((command, index) => (
        <Fragment key={command}>
          {joinOf(index, commands.length)}
          <span className="font-mono">{command}</span>
        </Fragment>
      ))}{" "}
      {commands.length === 1
        ? "is still running in the terminal: its files change under it."
        : "are still running in the terminals: their files change under them."}
    </p>
  );
}
