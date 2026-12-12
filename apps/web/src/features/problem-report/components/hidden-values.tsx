import type { HiddenValue } from "@repo/sdk";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";

const KIND_LABELS = {
  secret: "Secret",
  home: "Home folder",
  user: "Your user name",
  device: "This device's name",
  repo: "Repository",
  remote: "Remote",
  branch: "Branch",
  title: "Title",
  member: "Member",
  organisation: "Organisation",
  email: "Email address",
  path: "Path",
} as const satisfies Record<HiddenValue["kind"], string>;

export function HiddenValues({ hidden }: { hidden: readonly HiddenValue[] }) {
  const [shown, setShown] = useState(false);
  if (hidden.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-note-muted">
        {hidden.length === 1
          ? "1 private value hidden"
          : `${String(hidden.length)} private values hidden`}
        {" · "}
        <Button
          variant="brand-link"
          size="inline"
          aria-expanded={shown}
          onClick={() => {
            setShown(!shown);
          }}
        >
          {shown ? "Hide them again" : "Show what was hidden"}
        </Button>
      </p>
      {shown && (
        <Card size="snippet">
          <div
            role="region"
            aria-label="Hidden values"
            tabIndex={0}
            className="max-h-[min(160px,18dvh)] overflow-y-auto px-3 py-2 text-note-muted"
          >
            <ul>
              {hidden.map(({ kind, value }, index) => (
                <li key={index} className="flex gap-2">
                  <span className="w-36 shrink-0">{KIND_LABELS[kind]}</span>
                  {value === null ? (
                    <span>Never shown</span>
                  ) : (
                    <span className="min-w-0 font-mono break-all text-foreground">
                      {value}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      )}
    </div>
  );
}
