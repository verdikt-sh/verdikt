import { useLocation, useParams } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import {
  useLabelFeed,
  useReadLabelsOfUnlistedTask,
  useTaskLabelsRead,
  useUsedLabels,
} from "~/api/label.queries";
import {
  useLabelDialog,
  useLabelDialogActions,
} from "~/hooks/use-label-dialog";
import { useShortcut } from "~/hooks/use-shortcut";
import { typingReady } from "~/lib/host";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";
import { whenIdle } from "~/lib/when-idle";

const LABEL_DIALOG = loadedCode(
  () =>
    import("~/features/labels/components/label-dialog").then(
      (module) => module.LabelDialog,
    ),
  "labels",
);

const LabelDialog = loadedComponent(LABEL_DIALOG);

function LetTypingGo() {
  useShortcut("label-task", typingReady);
  return null;
}

function OpenLabelDialog() {
  const { ask, asked, opener, draft } = useLabelDialog();
  const { open, close } = useLabelDialogActions();
  const taskId = useParams({
    strict: false,
    select: (params) => params.taskId ?? null,
  });
  const page = useLocation({ select: ({ pathname }) => pathname });
  const { state, task } = useTaskLabelsRead(taskId);
  const asking =
    ask !== null &&
    (ask.kind === "task" && ask.page !== undefined
      ? ask.page === page
      : ask.taskId === taskId);
  const labelsOnceRead = useRef<string | null>(null);
  useUsedLabels(task?.space ?? null);
  useLabelFeed();
  useReadLabelsOfUnlistedTask(taskId);

  useEffect(
    () =>
      whenIdle(() => {
        void LABEL_DIALOG.load();
      }),
    [],
  );

  useShortcut("label-task", () => {
    if (asking) {
      close();
    } else if (state === "loading") {
      labelsOnceRead.current = taskId;
    } else if (task?.editable === true) {
      open({ kind: "task", taskId: task.taskId });
    } else if (taskId === null && draft !== null) {
      open({ kind: "draft", taskId: null, draft });
    } else {
      typingReady();
    }
  });

  const editable = task?.editable === true;
  useEffect(() => {
    const awaited = labelsOnceRead.current;
    if (awaited === null || (awaited === taskId && state === "loading")) {
      return;
    }
    labelsOnceRead.current = null;
    if (awaited === taskId && editable) {
      open({ kind: "task", taskId: awaited });
    } else {
      typingReady();
    }
  }, [editable, open, state, taskId]);

  useEffect(() => (asking ? typingReady : undefined), [asking]);

  useEffect(() => {
    if (ask !== null && !asking) {
      close();
    }
  }, [ask, asking, close]);

  useEffect(() => close, [close]);

  return asking ? (
    <LabelDialog
      key={asked}
      ask={ask}
      opener={opener}
      onClose={close}
      onFieldFocus={typingReady}
    />
  ) : null;
}

export function LabelDialogContainer({ appOpen }: { appOpen: boolean }) {
  return appOpen ? <OpenLabelDialog /> : <LetTypingGo />;
}
