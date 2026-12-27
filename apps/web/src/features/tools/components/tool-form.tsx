import type { StartSecret, ToolDetail, ToolInput } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useRef, useState } from "react";

import { ErrorLine } from "~/components/error-line";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { UploadingSpinner } from "~/components/uploading-spinner";
import {
  ArgumentsField,
  ToolField,
} from "~/features/tools/components/tool-field";
import { ToolSecretField } from "~/features/tools/components/tool-secret-field";
import type { ToolRun } from "~/features/tools/hooks/use-tool-run";
import { secretPlaceOf } from "~/features/tools/lib/tool-text";
import {
  ARGUMENTS,
  valueOf,
  valueProblem,
} from "~/features/tools/lib/tool-values";
import { useConfirm } from "~/hooks/use-confirm";
import { useSecretEntry } from "~/hooks/use-secret-entry";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";
import type { ListedTool } from "~/lib/tool-ref";

type ToolFormProps = {
  listed: ListedTool;
  detail: ToolDetail | null;
  run: ToolRun;
  canRun: boolean;
  shortcut?: boolean;
  children?: ReactNode;
};

const SAME_PRESS_MS = 500;

const HOME = "~";

const NO_SECRETS: readonly StartSecret[] = [];

function runLabel({
  missing,
  trusted,
}: {
  missing: boolean;
  trusted: boolean;
}): string {
  if (missing) return trusted ? "Save and run" : "Save, trust and run";
  return trusted ? "Run" : "Trust and run";
}

function RunsIn({
  runsIn,
  secrets,
}: {
  runsIn: string;
  secrets: readonly StartSecret[];
}) {
  return (
    <>
      <p>Runs in {runsIn === HOME ? "your home folder" : runsIn}</p>
      {secrets.map((secret) => {
        const place = secretPlaceOf(secret);
        return place === null ? null : (
          <p key={secret.name}>
            {secret.name} comes from {place}
          </p>
        );
      })}
    </>
  );
}

function FormNote({
  saves,
  detail,
}: {
  saves: boolean;
  detail: ToolDetail | null;
}) {
  if (saves) {
    return (
      <p>
        Kept {THIS_DEVICE.keptIn},
        <br />
        never given to the agent
      </p>
    );
  }
  return detail === null ? null : (
    <RunsIn runsIn={detail.runsIn} secrets={detail.foundSecrets} />
  );
}

function UnreadableSecrets() {
  return (
    <div className="flex flex-col items-start gap-1">
      <ErrorLine
        id="tool-secrets-unreadable"
        text={MESSAGES["SECRET.UNREADABLE"].text}
      />
      <Link
        to="/settings/secrets"
        className="text-note-muted underline underline-offset-2 hover:text-foreground"
      >
        Settings › Secrets
      </Link>
    </div>
  );
}

function useSamePress(): { again: () => boolean; forget: () => void } {
  const pressedAt = useRef(Number.NEGATIVE_INFINITY);
  return {
    again: () => {
      const now = performance.now();
      if (now - pressedAt.current < SAME_PRESS_MS) return true;
      pressedAt.current = now;
      return false;
    },
    forget: () => {
      pressedAt.current = Number.NEGATIVE_INFINITY;
    },
  };
}

export function ToolForm({
  listed,
  detail,
  run,
  canRun,
  shortcut = true,
  children,
}: ToolFormProps) {
  const { tool, repoId } = listed;
  const id = useId();
  const fieldId = (name: string): string => `${id}-${name}`;
  const focus = (name: string): void => {
    document.getElementById(fieldId(name))?.focus();
  };
  const secrets = detail?.foundSecrets ?? NO_SECRETS;
  const unreadable = secrets.some(({ found }) => found === "unreadable");
  const missing = unreadable
    ? NO_SECRETS
    : secrets.filter(({ ready }) => !ready);
  const entry = useSecretEntry(missing);
  const [tried, setTried] = useState(false);
  const samePress = useSamePress();
  const problemOf = (input: ToolInput): string | null =>
    valueProblem(input, run.typed);
  const isLeftEmpty = (name: string): boolean =>
    run.leftEmpty.includes(name) && (run.typed[name] ?? "") === "";
  const change = (name: string, value: string): void => {
    samePress.forget();
    run.type({ ...run.typed, [name]: value });
  };
  const ready =
    canRun &&
    detail !== null &&
    !unreadable &&
    !entry.saving &&
    missing.every(({ name }) => (entry.values[name] ?? "").trim() !== "");

  const go = async (): Promise<void> => {
    if (run.running || !ready) return;
    const wrong = tool.inputs.find((input) => problemOf(input) !== null);
    if (wrong !== undefined) {
      setTried(true);
      focus(wrong.name);
      return;
    }
    if (samePress.again()) return;
    if (missing.length > 0) {
      const refused = await entry.save();
      if (refused !== null) {
        focus(refused);
        return;
      }
    }
    setTried(false);
    run.start();
  };
  useConfirm(
    () => {
      void go();
    },
    shortcut && !run.running && ready,
  );

  return (
    <form
      aria-label={`Run ${tool.name}`}
      noValidate
      className="flex flex-col gap-4"
      onKeyDownCapture={(event) => {
        if (event.repeat && event.key === "Enter") event.preventDefault();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        void go();
      }}
    >
      {tool.inputs.length === 0 && tool.problem === null && (
        <ArgumentsField
          id={fieldId(ARGUMENTS)}
          value={run.typed[ARGUMENTS] ?? ""}
          leftEmpty={isLeftEmpty(ARGUMENTS)}
          onChange={(value) => {
            change(ARGUMENTS, value);
          }}
        />
      )}
      {tool.inputs.map((input) => (
        <ToolField
          key={input.name}
          id={fieldId(input.name)}
          input={input}
          value={valueOf(input, run.typed)}
          leftEmpty={isLeftEmpty(input.name)}
          error={tried ? problemOf(input) : null}
          repo={
            repoId === null || tool.repoName === null
              ? null
              : { id: repoId, name: tool.repoName }
          }
          onChange={(value) => {
            change(input.name, value);
          }}
        />
      ))}
      {unreadable && <UnreadableSecrets />}
      {missing.map((secret) => (
        <ToolSecretField
          key={secret.name}
          id={fieldId(secret.name)}
          secret={secret}
          repoName={tool.repoName}
          envFileUnreadable={detail?.envFileUnreadable ?? false}
          value={entry.values[secret.name] ?? ""}
          error={entry.errors[secret.name] ?? null}
          saving={entry.saving}
          onChange={(value) => {
            entry.change(secret.name, value);
          }}
        />
      ))}
      {run.changedMeanwhile && (
        <ErrorLine
          id={fieldId("changed")}
          text={MESSAGES["TOOL.CHANGED_MEANWHILE"].text}
        />
      )}
      {children}
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0 text-note-muted">
          <FormNote
            saves={missing.length > 0}
            detail={children === undefined ? detail : null}
          />
        </div>
        {run.running ? (
          <Button
            key="stop"
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              if (!samePress.again()) run.stop();
            }}
          >
            <UploadingSpinner className="size-3.5" />
            Stop
          </Button>
        ) : (
          <Button key="run" type="submit" size="sm" disabled={!ready}>
            {runLabel({
              missing: missing.length > 0,
              trusted: (detail ?? tool).trust === "trusted",
            })}
            {shortcut && (
              <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
            )}
          </Button>
        )}
      </div>
    </form>
  );
}
