import {
  type KeptSecret,
  type SecretRefusal,
  type SecretSet,
  type SetSecretInput,
} from "@repo/sdk";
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
import { useConfirm } from "~/hooks/use-confirm";
import { formatCount } from "~/lib/format";
import { type MessageCode, messageOf } from "~/lib/messages";
import { flowListText, THIS_DEVICE } from "~/lib/secret-place";

type SecretDialogProps = {
  replacing: KeptSecret | null;
  flows: string[];
  keptWhere: string;
  shortest: number;
  opener: HTMLElement | null;
  pending: boolean;
  onSave: (input: SetSecretInput) => Promise<SecretSet>;
  onClose: () => void;
};

type NotSet = SecretSet & { state: Exclude<SecretSet["state"], "set"> };

type Scope = { key: string; label: string; flows: string[] | null };

const EVERY_FLOW: Scope = {
  key: " every flow",
  label: "Every flow",
  flows: null,
};

const REFUSALS = {
  name: "SECRET.NAME",
  short: "SECRET.SHORT",
  flows: "SECRET.FLOWS",
} as const satisfies Record<SecretRefusal, MessageCode>;

const NOT_SET = {
  refused: "SECRET.NOT_SAVED",
  "no-place": "SECRET.NO_PLACE",
  unreadable: "SECRET.UNREADABLE_NOT_SAVED",
  unwritable: "SECRET.NOT_SAVED",
} as const satisfies Record<Exclude<SecretSet["state"], "set">, MessageCode>;

function textOf(result: NotSet, shortest: number): string {
  const code =
    result.refusal === null ? NOT_SET[result.state] : REFUSALS[result.refusal];
  return messageOf(code, {
    shortest: formatCount(shortest),
    device: THIS_DEVICE.device,
    keyring: THIS_DEVICE.keyring,
  }).text;
}

function onlyFor(flows: string[]): Scope {
  return {
    key: flows.join(" "),
    label: `Only ${flowListText(flows)}`,
    flows,
  };
}

function scopesOf(flows: string[], kept: string[] | null): Scope[] {
  const scopes = [EVERY_FLOW, ...flows.map((flow) => onlyFor([flow]))];
  if (kept === null || scopes.some(({ key }) => key === onlyFor(kept).key)) {
    return scopes;
  }
  return [...scopes, onlyFor(kept)];
}

export function SecretDialog({
  replacing,
  flows,
  keptWhere,
  shortest,
  opener,
  pending,
  onSave,
  onClose,
}: SecretDialogProps) {
  const first = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(replacing?.name ?? "");
  const [value, setValue] = useState("");
  const kept = replacing?.flows ?? null;
  const scopes = scopesOf(flows, kept);
  const [scope, setScope] = useState(
    kept === null ? EVERY_FLOW.key : onlyFor(kept).key,
  );
  const [refused, setRefused] = useState<NotSet | null>(null);
  const ready = name.trim().length > 0 && value.length > 0 && !pending;
  const save = (): void => {
    if (!ready) {
      return;
    }
    onSave({
      name: name.trim(),
      value,
      flows: scopes.find(({ key }) => key === scope)?.flows ?? null,
    }).then(
      (result) => {
        if (result.state === "set") {
          onClose();
          return;
        }
        setRefused({ state: result.state, refusal: result.refusal });
      },
      () => {
        onClose();
      },
    );
  };
  useConfirm(save, ready);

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
              ? "A script gets it when its step names it."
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
              <FieldLabel htmlFor="secret-flows">Flows</FieldLabel>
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
              <ErrorLine id="secret-refused" text={textOf(refused, shortest)} />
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
