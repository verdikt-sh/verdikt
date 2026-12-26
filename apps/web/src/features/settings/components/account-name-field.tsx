import { memberNameSchema } from "@repo/sdk/server";
import { useRef, useState } from "react";

import { Input } from "~/components/ui/input";

type AccountNameFieldProps = {
  name: string;
  onRename: (name: string) => void;
};

export function AccountNameField({ name, onRename }: AccountNameFieldProps) {
  const [draft, setDraft] = useState(name);
  const [shown, setShown] = useState(name);
  const cancelled = useRef(false);
  if (shown !== name) {
    setShown(name);
    setDraft(name);
  }

  const commit = (): void => {
    const next = draft.trim();
    if (
      cancelled.current ||
      next === name ||
      !memberNameSchema.safeParse(next).success
    ) {
      cancelled.current = false;
      setDraft(name);
      return;
    }
    setDraft(next);
    onRename(next);
  };

  return (
    <Input
      aria-label="Your name"
      className="w-56 max-w-full"
      autoComplete="name"
      maxLength={memberNameSchema.maxLength ?? undefined}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.stopPropagation();
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
}
