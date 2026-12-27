import { useOwnTaskId } from "~/hooks/use-task-on-screen";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";

const ToolsUsed = loadedComponent(
  loadedCode(
    () =>
      import("~/features/tools/components/tools-used").then(
        (module) => module.ToolsUsed,
      ),
    "tools used",
  ),
);

export function ToolsUsedContainer() {
  const taskId = useOwnTaskId();
  return taskId === null ? null : <ToolsUsed key={taskId} taskId={taskId} />;
}
