import type { KeptSecret, SecretSet, SetSecretInput } from "@repo/sdk";
import { useRef, useState } from "react";

import { ErrorLine } from "~/components/error-line";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { useConfirmDialog } from "~/hooks/use-confirm";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { secretUserText } from "~/lib/secret-place";
import {
  notSetTextOf,
  notSetOf,
  type SecretNotSet,
} from "~/lib/secret-refusal";

type SecretDialogProps = {
  replacing: KeptSecret | null;
  flows: string[];
  tools: string[];
  keptWhere: string;
  spaceNote?: string | undefined;
  shortest: number;
  opener: HTMLElement | null;
  pending: boolean;
  onSave: (input: Omit<SetSecretInput, "from">) => Promise<SecretSet>;
  onClose: () => void;
};

type Scope = {
  key: string;
  label: string;
  flows: string[] | null;
  tools: string[];
};

const EVERYONE: Scope = {
  key: " everyone",
  label: "Every flow and tool",
  flows: null,
  tools: [],
};

function onlyFor(flows: string[], tools: string[]): Scope {
  const users = secretUserText({ flows, tools });
  return { key: users, label: `Only ${users}`, flows, tools };
}

function keptScopeOf(replacing: KeptSecret | null): Scope {
  const flows = replacing?.flows ?? null;
  return flows === null ? EVERYONE : onlyFor(flows, replacing?.tools ?? []);
}

function scopesOf(
  { flows, tools }: { flows: string[]; tools: string[] },
  kept: Scope,
): Scope[] {
  const scopes = [
    EVERYONE,
    ...flows.map((flow) => onlyFor([flow], [])),
    ...tools.map((tool) => onlyFor([], [tool])),
  ];
  return scopes.some(({ key }) => key === kept.key)
    ? scopes
    : [...scopes, kept];
}

export function SecretDialog({
  replacing,
  flows,
  tools,
  keptWhere,
  spaceNote,
  shortest,
  opener,
  pending,
  onSave,
  onClose,
}: SecretDialogProps) {
  const first = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(replacing?.name ?? "");
  const [value, setValue] = useState("");
  const kept = keptScopeOf(replacing);
  const scopes = scopesOf({ flows, tools }, kept);
  const [scope, setScope] = useState(kept.key);
  const [refused, setRefused] = useState<SecretNotSet | null>(null);
  const ready = name.trim().length > 0 && value.length > 0 && !pending;
  const save = (): void => {
    if (!ready) {
      return;
    }
    const chosen = scopes.find(({ key }) => key === scope) ?? kept;
    onSave({
      name: name.trim(),
      value,
      flows: chosen.flows,
      tools: chosen.tools,
    }).then(
      (result) => {
        const notSet = notSetOf(result);
        if (notSet === null) {
          onClose();
          return;
        }
        setRefused(notSet);
      },
      () => {
        onClose();
      },
    );
  };
  useConfirmDialog(save, ready);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) {
          onClose();
        }
      }}
    >
      <DialogContent
        layout="flush"
        showCloseButton={false}
        initialFocus={first}
        returnFocusTo={opener}
        className="sm:max-w-120"
      >
        <DialogHeader>
          <DialogTitle scale="dialog">
            {replacing === null ? "Add a secret" : `Replace ${replacing.name}`}
          </DialogTitle>
          <DialogDescription scale="dialog">
            {replacing === null
              ? "A script gets it when its step names it, a tool when its header does."
              : "The next script that starts gets the new value."}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="secret-name">Name</FieldLabel>
              <Input
                id="secret-name"
                ref={replacing === null ? first : undefined}
                variant="code"
                autoComplete="off"
                spellCheck={false}
                placeholder="SLACK_BOT_TOKEN"
                readOnly={replacing !== null}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setRefused(null);
                }}
              />
              <FieldDescription>As the script reads it.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="secret-value">Value</FieldLabel>
              <Input
                id="secret-value"
                ref={replacing === null ? undefined : first}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={value}
                onChange={(event) => {
                  setValue(event.target.value);
                  setRefused(null);
                }}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="secret-flows">Flows and tools</FieldLabel>
              <Select
                value={scope}
                onValueChange={(chosen) => {
                  setScope(chosen);
                  setRefused(null);
                }}
              >
                <SelectTrigger id="secret-flows" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {scopes.map(({ key, label }) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {refused === null ? null : (
              <ErrorLine
                id="secret-refused"
                text={notSetTextOf(refused, shortest)}
              />
            )}
            {spaceNote === undefined ? null : (
              <p className="text-note-muted">{spaceNote}</p>
            )}
            <p className="text-note-muted">
              {keptWhere}{" "}
              {
                messageOf("SECRET.SHORT", { shortest: formatCount(shortest) })
                  .text
              }
            </p>
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" size="sm" disabled={pending}>
              Cancel
            </Button>
          </DialogClose>
          <Button size="sm" disabled={!ready} onClick={save}>
            Save
            <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
