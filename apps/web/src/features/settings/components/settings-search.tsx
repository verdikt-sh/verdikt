import { Link, useNavigate } from "@tanstack/react-router";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import type { Setting } from "~/features/settings/lib/setting";
import {
  searchableSettings,
  settingsMatching,
} from "~/features/settings/lib/settings-search";
import { SETTINGS_SECTION_LABELS, settingsPath } from "~/lib/settings-section";

type SettingsSearchProps = {
  platform: string | null;
  onFind: (setting: Setting) => void;
  children: ReactNode;
};

const STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

export function SettingsSearch({
  platform,
  onFind,
  children,
}: SettingsSearchProps) {
  const navigate = useNavigate();
  const field = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const found = searching
    ? settingsMatching(searchableSettings(platform), query)
    : [];

  function moveFocus(event: KeyboardEvent, step: number): void {
    const stops = [
      field.current,
      ...(results.current?.querySelectorAll("a") ?? []),
    ];
    const at = stops.findIndex((stop) => stop === document.activeElement);
    const next = stops[at + step];
    if (at !== -1 && next !== undefined) {
      event.preventDefault();
      next?.focus();
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    const step = STEPS[event.key];
    if (event.key === "Escape" && query !== "") {
      event.preventDefault();
      setQuery("");
      field.current?.focus();
    } else if (searching && step !== undefined) {
      moveFocus(event, step);
    }
  }

  function openFirst(event: KeyboardEvent): void {
    const [first] = found;
    if (
      event.key !== "Enter" ||
      event.nativeEvent.isComposing ||
      first === undefined
    ) {
      return;
    }
    event.preventDefault();
    onFind(first);
    void navigate({ to: settingsPath(first.section) });
  }

  return (
    <div className="flex flex-col">
      <Input
        ref={field}
        type="search"
        aria-label="Search settings"
        placeholder="Search settings"
        className="mt-3 h-7 shrink-0"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        onKeyDown={(event) => {
          openFirst(event);
          onKeyDown(event);
        }}
      />
      {searching ? (
        <div
          ref={results}
          role="group"
          aria-label="Results"
          className="mt-3 flex flex-col"
        >
          {found.map((setting, index) => (
            <Button
              key={setting.id}
              asChild
              variant="sidebar-result"
              size="nav-row"
            >
              <Link
                to={settingsPath(setting.section)}
                onKeyDown={onKeyDown}
                data-selected={index === 0}
                onClick={() => {
                  onFind(setting);
                }}
              >
                <span className="min-w-0 flex-1 truncate">{setting.title}</span>
                {setting.title !== SETTINGS_SECTION_LABELS[setting.section] && (
                  <span className="shrink-0 text-label text-muted-foreground">
                    {SETTINGS_SECTION_LABELS[setting.section]}
                  </span>
                )}
              </Link>
            </Button>
          ))}
          {found.length === 0 && (
            <p role="status" className="px-2 py-1 text-item-detail-muted">
              No setting matches.
            </p>
          )}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
