import type { Task } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useNavigate, useRouter } from "@tanstack/react-router";

import { usePutDownTask } from "~/api/team.mutations";
import { notify } from "~/lib/notify";

export function usePutDown(): (task: Task) => void {
  const navigate = useNavigate();
  const router = useRouter();
  const putDownTask = usePutDownTask();

  return (task) => {
    putDownTask.mutate(
      { taskId: task.id },
      {
        onSuccess: () => {
          const shown: { taskId?: string } =
            router.state.matches.at(-1)?.params ?? {};
          if (shown.taskId === task.id) {
            void navigate({
              to: "/board/tasks/$taskId",
              params: { taskId: task.id },
              replace: true,
            });
          }
        },
        onError: (error) => {
          notify(exceptionCodeOf(error) ?? "UNEXPECTED");
        },
      },
    );
  };
}
