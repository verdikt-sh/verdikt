import type { ReportedFailure } from "@repo/sdk";
import { exceptionCodeOf, failedRequestOf } from "@repo/sdk/exception-codes";

import type { showNotice, Toaster } from "~/components/ui/sonner";
import {
  MESSAGES,
  type MessageCode,
  type MessageValues,
  messageOf,
} from "~/lib/messages";
import { askProblemReport } from "~/lib/problem-report-ask";

type CodeWithAction = {
  [Code in MessageCode]: (typeof MESSAGES)[Code] extends { action: string }
    ? Code
    : never;
}[MessageCode];

type FailureFallback =
  | MessageCode
  | { code: MessageCode; values: MessageValues };

type Sonner = { Toaster: typeof Toaster; showNotice: typeof showNotice };

const listeners = new Set<() => void>();
let requested = false;
let sonner: Promise<Sonner | null> | undefined;

export function toasterRequested(): boolean {
  return requested;
}

export function onToasterRequested(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function loadSonner(): Promise<Sonner | null> {
  sonner ??= import("~/components/ui/sonner").catch((error: unknown) => {
    console.error("Verdikt could not load its notices.", error);
    return null;
  });
  return sonner;
}

export function notify(code: MessageCode, values?: MessageValues): void {
  show(({ showNotice }) => showNotice(noticeOf(code, values)));
}

export function notifyFailure(error: unknown, fallback: FailureFallback): void {
  const { code, values } =
    typeof fallback === "string"
      ? { code: fallback, values: undefined }
      : fallback;
  const shown = exceptionCodeOf(error) ?? code;
  const failure = failureNotice(error, shown);
  show(({ showNotice }) =>
    showNotice({ ...noticeOf(shown, values), ...failure }),
  );
}

export function notifyFixedFailure(error: unknown, code: MessageCode): void {
  const failure = failureNotice(error, exceptionCodeOf(error) ?? code);
  show(({ showNotice }) => showNotice({ ...noticeOf(code), ...failure }));
}

export function notifyUndoable(
  code: CodeWithAction,
  { detail, onUndo }: { detail: string; onUndo: () => void },
): () => void {
  return showDismissible(({ showNotice }) =>
    showNotice({
      ...MESSAGES[code],
      detail,
      blurOnAction: true,
      onAction: onUndo,
    }),
  );
}

export function notifyRetryable(
  code: CodeWithAction,
  {
    error,
    detail,
    onRetry,
  }: { error: unknown; detail: string; onRetry: () => void },
): void {
  const failure = failureNotice(error, exceptionCodeOf(error) ?? code);
  show(({ showNotice }) =>
    showNotice({
      ...MESSAGES[code],
      ...failure,
      id: code,
      detail,
      onAction: onRetry,
    }),
  );
}

export function notifyWithAction(
  code: CodeWithAction,
  {
    values,
    success = false,
    onAction,
  }: { values: MessageValues; success?: boolean; onAction: () => void },
): void {
  show(({ showNotice }) =>
    showNotice({
      ...noticeOf(code, values),
      tone: success ? "success" : "neutral",
      onAction,
    }),
  );
}

export function notifyDismissible(code: MessageCode): () => void {
  return showDismissible(({ showNotice }) => showNotice(messageOf(code)));
}

function showDismissible(post: (loaded: Sonner) => () => void): () => void {
  let dismiss: (() => void) | null = null;
  show((loaded) => {
    dismiss = post(loaded);
  });
  return () => {
    show(() => dismiss?.());
  };
}

export function notifySaveRefused(error: unknown, retry?: () => void): void {
  const failure = failureNotice(
    error,
    exceptionCodeOf(error) ?? "CHANGE.NOT_SAVED",
  );
  show(({ showNotice }) =>
    showNotice({
      ...noticeOf("CHANGE.NOT_SAVED"),
      ...failure,
      onAction: retry,
    }),
  );
}

function failureNotice(error: unknown, code: MessageCode) {
  const request = failedRequestOf(error);
  const failure: ReportedFailure = {
    code,
    requestId: request?.requestId ?? null,
    procedure: request?.procedure ?? null,
    at: new Date().toISOString(),
  };
  return {
    tone: "error",
    onReport: (anchor: DOMRect) => {
      askProblemReport("report", {
        failure,
        anchor,
        sessionId: request?.sessionId ?? null,
      });
    },
  } as const;
}

function noticeOf(code: MessageCode, values?: MessageValues) {
  return { ...messageOf(code, values), id: code };
}

function show(post: (loaded: Sonner) => unknown): void {
  if (!requested) {
    requested = true;
    for (const listener of listeners) {
      listener();
    }
  }
  void loadSonner().then((loaded) => {
    if (loaded !== null) {
      post(loaded);
    }
  });
}
