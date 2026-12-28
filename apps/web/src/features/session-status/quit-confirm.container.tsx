import type { LiveScript } from "@repo/sdk";
import type { QuitDecision, QuitSubject } from "@repo/sdk/electron-bridge";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useTaskList } from "~/api/task.queries";
import { readLiveScripts } from "~/hooks/use-live-scripts";
import {
  readSessionSilent,
  readSessionWorking,
} from "~/hooks/use-session-statuses";
import { answerQuit, onQuitRequest } from "~/lib/host";
import { taskListQuery } from "~/lib/host-queries";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { fileNameOf } from "~/lib/script-file";
import { everyTask } from "~/lib/task-cache";

const QuitConfirmDialog = loadedComponent(
  loadedCode(
    () =>
      import("~/features/session-status/components/quit-confirm-dialog").then(
        (module) => module.QuitConfirmDialog,
      ),
    "quit question",
  ),
);

function sayAsking(): void {
  answerQuit("asking");
}

export function QuitConfirmContainer() {
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState<{
    subject: QuitSubject;
    working: readonly string[];
    silent: readonly string[];
    running: readonly LiveScript[];
  } | null>(null);

  useEffect(
    () =>
      onQuitRequest((subject) => {
        const list = queryClient.getQueryData(taskListQuery().queryKey);
        const sessions = (list === undefined ? [] : everyTask(list)).flatMap(
          (task) => task.sessions,
        );
        const found = sessions.filter(readSessionWorking).map(({ id }) => id);
        const silent = sessions.filter(readSessionSilent).map(({ id }) => id);
        const running = readLiveScripts();
        if (found.length === 0 && silent.length === 0 && running.length === 0) {
          answerQuit("quit");
          return;
        }
        setQuestion({ subject, working: found, silent, running });
      }),
    [queryClient],
  );

  if (question === null) {
    return null;
  }
  const settle = (answer: QuitDecision): void => {
    setQuestion(null);
    answerQuit(answer);
  };
  return (
    <QuitQuestion key={question.subject} {...question} onAnswer={settle} />
  );
}

function QuitQuestion({
  subject,
  working,
  silent,
  running,
  onAnswer,
}: {
  subject: QuitSubject;
  working: readonly string[];
  silent: readonly string[];
  running: readonly LiveScript[];
  onAnswer: (answer: QuitDecision) => void;
}) {
  const { data: list } = useTaskList();
  const tasks = list === undefined ? [] : everyTask(list);
  const sessions = tasks.flatMap((task) =>
    task.sessions
      .filter(({ id }) => working.includes(id) || silent.includes(id))
      .map((session) => ({
        id: session.id,
        title: session.title,
        taskTitle: task.title,
        silent: silent.includes(session.id),
      })),
  );
  const scripts = running.map((script) => ({
    id: script.id,
    name: fileNameOf(script.script),
    taskTitle: tasks.find((task) => task.id === script.taskId)?.title ?? "",
  }));
  return (
    <QuitConfirmDialog
      subject={subject}
      sessions={sessions}
      scripts={scripts}
      onShown={sayAsking}
      onKeep={() => {
        onAnswer("keep");
      }}
      onQuit={() => {
        onAnswer("quit");
      }}
    />
  );
}
