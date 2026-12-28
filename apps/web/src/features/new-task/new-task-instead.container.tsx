import { useNewTaskRequest } from "~/hooks/use-new-task-request";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";

const StartInNewTask = loadedComponent(
  loadedCode(
    () =>
      import("~/features/new-task/components/start-in-new-task").then(
        (module) => module.StartInNewTask,
      ),
    "start in a new task",
  ),
);

export function NewTaskInsteadContainer() {
  const request = useNewTaskRequest();
  return request === null ? null : <StartInNewTask request={request} />;
}
