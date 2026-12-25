import { useEffect, useEffectEvent, useId, useRef, useState } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  type CommandDraft,
  readCommandDraft,
} from "~/features/settings/lib/open-in-list";
import { useConfirm } from "~/hooks/use-confirm";

type OpenInFormProps = {
  command: CommandDraft | null;
  onSubmit: (draft: CommandDraft) => void;
  onCancel: () => void;
};

export function OpenInForm({ command, onSubmit, onCancel }: OpenInFormProps) {
  const [name, setName] = useState(command?.name ?? "");
  const [line, setLine] = useState(command?.command ?? "");
  const nameRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const cancel = useEffectEvent(onCancel);
  const nameId = useId();
  const commandId = useId();
  const draft = readCommandDraft({ name, command: line });

  useConfirm(() => {
    if (draft !== null) {
      onSubmit(draft);
    }
  }, draft !== null);

  useEffect(() => {
    nameRef.current?.focus();
    const form = formRef.current;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancel();
      }
    };
    form?.addEventListener("keydown", onKeyDown);
    return () => {
      form?.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <form
      ref={formRef}
      aria-label={
        command === null ? "Add a custom command" : "Edit the custom command"
      }
      className="flex flex-col gap-2.5 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft !== null) {
          onSubmit(draft);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
        <Field>
          <FieldLabel htmlFor={nameId}>Name</FieldLabel>
          <Input
            ref={nameRef}
            id={nameId}
            placeholder="Lazygit"
            autoComplete="off"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={commandId}>Command</FieldLabel>
          <Input
            id={commandId}
            placeholder="code -n {path}"
            autoComplete="off"
            spellCheck={false}
            variant="code"
            value={line}
            onChange={(event) => {
              setLine(event.target.value);
            }}
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-note-muted">
          <code className="font-mono text-detail text-foreground">
            {"{path}"}
          </code>{" "}
          is replaced by the task&apos;s worktree, or by the file being opened.
          The command runs in your login shell.
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" size="sm" aria-disabled={draft === null}>
          {command === null ? "Add" : "Save"}
          <ShortcutHint id="confirm" tone="on-primary" className="ml-1" />
        </Button>
      </div>
    </form>
  );
}
