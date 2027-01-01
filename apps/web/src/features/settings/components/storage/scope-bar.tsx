import { Link } from "@tanstack/react-router";
import { LoaderCircle } from "lucide-react";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import type { StorageView } from "~/features/settings/lib/storage-view";
import { formatCounted } from "~/lib/format";
import { DEFAULT_SCOPE } from "~/lib/storage-search";

type ScopeBarProps = {
  view: StorageView;
  isResetting: boolean;
  onScope: (scope: string) => void;
  onReset: (opener: HTMLElement | null) => void;
};

export function ScopeBar({
  view,
  isResetting,
  onScope,
  onReset,
}: ScopeBarProps) {
  const scopes = useRef<HTMLDivElement>(null);
  const { scope, isDefault, settings, choices, nameOf } = view;
  const own = isDefault
    ? 0
    : settings.chosenKeep.length + settings.chosenSend.length;
  return (
    <div className="-mt-2 mb-7 flex flex-wrap items-center gap-2">
      <RadioGroup
        ref={scopes}
        layout="segments"
        aria-label="Applies to"
        className="max-w-full overflow-x-auto"
        value={scope}
        onValueChange={onScope}
      >
        {choices.scopes.map((one) => (
          <RadioGroupItem
            key={one.scope}
            variant="segment"
            value={one.scope}
            className="shrink-0"
          >
            {nameOf(one.scope)}
          </RadioGroupItem>
        ))}
      </RadioGroup>
      {own === 0 ? null : (
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          aria-busy={isResetting || undefined}
          aria-disabled={isResetting || undefined}
          onClick={() => {
            if (isResetting) {
              return;
            }
            const shown =
              scopes.current?.querySelector<HTMLElement>(
                "[aria-checked=true]",
              ) ?? null;
            shown?.focus();
            onReset(shown);
          }}
        >
          {isResetting ? (
            <LoaderCircle
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-pulse!"
            />
          ) : null}
          Reset {formatCounted(own, { one: "choice", other: "choices" })}
        </Button>
      )}
    </div>
  );
}

export function BelongsToDevice({ noun }: { noun: string }) {
  return (
    <p className="py-3 text-note-muted">
      Caches, backups, logs and the total limit belong to the {noun}, not to an
      organization.{" "}
      <Button asChild variant="inline-link" size="inline">
        <Link to="/settings/storage" search={{ scope: DEFAULT_SCOPE }}>
          See them in Default
        </Link>
      </Button>
    </p>
  );
}
