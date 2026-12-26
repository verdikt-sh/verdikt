import { Link, useNavigate } from "@tanstack/react-router";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import type { Setting } from "~/features/settings/lib/setting";
import {
  opensAtTop,
  type SearchScope,
  searchableSettings,
  settingsMatching,
} from "~/features/settings/lib/settings-search";
import { useClose } from "~/hooks/use-close";
import { SETTINGS_SECTION_LABELS, settingsPath } from "~/lib/settings-section";

type SettingsSearchProps = {
  scope: SearchScope;
  onFind: (setting: Setting) => void;
  children: ReactNode;
};

const STEPS: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

function announcement(count: number, opened: Setting | null): string {
  if (opened !== null) {
    const page = SETTINGS_SECTION_LABELS[opened.section];
    return opened.title === page
      ? `${page} shown`
      : `${opened.title} shown in ${page}`;
  }
  if (count === 0) {
    return "No setting matches.";
  }
  return count === 1 ? "1 result" : `${String(count)} results`;
}

export function SettingsSearch({
  scope,
  onFind,
  children,
}: SettingsSearchProps) {
  const navigate = useNavigate();
  const field = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<Setting | null>(null);
  const searching = query.trim() !== "";
  const found = searching
    ? settingsMatching(searchableSettings(scope), query)
    : [];

  function search(text: string): void {
    setQuery(text);
    setOpened(null);
  }

  useClose(
    (event) => {
      if (query === "") {
        return;
      }
      event.preventDefault();
      if (results.current?.contains(document.activeElement) === true) {
        field.current?.focus();
      }
      search("");
    },
    { layer: true },
  );

  function open(setting: Setting): void {
    setOpened(setting);
    onFind(setting);
  }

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
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (searching && step !== undefined) {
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
    open(first);
    void navigate({
      to: settingsPath(first.section),
      resetScroll: opensAtTop(first),
    });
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
          search(event.target.value);
        }}
        onKeyDown={(event) => {
          openFirst(event);
          onKeyDown(event);
        }}
      />
      <p
        role="status"
        className={
          searching && found.length === 0
            ? "mt-3 px-2 py-1 text-item-detail-muted"
            : "sr-only"
        }
      >
        {searching ? announcement(found.length, opened) : ""}
      </p>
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
                resetScroll={opensAtTop(setting)}
                onKeyDown={onKeyDown}
                data-selected={index === 0}
                onClick={() => {
                  open(setting);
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
        </div>
      ) : (
        children
      )}
    </div>
  );
}
