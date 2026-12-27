import type {
  SessionAdditionKind,
  SessionAdditionPart,
  SessionAdditions,
} from "@repo/sdk/session";
import { type ReactNode, useId, useState } from "react";

import { Button } from "~/components/ui/button";
import { FilledText } from "~/features/settings/components/filled-text";
import { SettingLine } from "~/features/settings/components/setting-line";
import {
  ADDITION_SETTINGS,
  AGENT_SETTINGS,
} from "~/features/settings/lib/agent-settings";
import type { Setting } from "~/features/settings/lib/setting";
import { formatCounted } from "~/lib/format";

const ADDITION_DETAILS: Record<SessionAdditionKind, string> = {
  "flow-step": "Added when a session runs a step of a flow",
  "flow-change": "Added when you ask an agent to change a flow",
  "flow-new": "Added when you ask an agent to write a flow",
  "tool-change": "Added when you ask an agent to change a tool",
  "tool-new": "Added when you ask an agent to write a tool",
};

const PLACE_LABELS: Record<SessionAdditionPart["place"], string> = {
  "system-prompt": "Added to the system prompt",
  "first-message": "Sent as the first message",
};

function TextLine({
  setting,
  detail,
  children,
}: {
  setting: Setting;
  detail: string;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  const textId = useId();
  const action = shown ? "Hide" : "Read";
  return (
    <div>
      <SettingLine setting={setting} detail={detail}>
        <Button
          size="sm"
          variant="ghost-muted"
          aria-expanded={shown}
          aria-controls={textId}
          aria-label={`${action} ${setting.title}`}
          onClick={() => {
            setShown((now) => !now);
          }}
        >
          {action}
        </Button>
      </SettingLine>
      <div id={textId}>
        {shown && <div className="flex flex-col gap-3 pb-4">{children}</div>}
      </div>
    </div>
  );
}

export function CommonTextLine({
  text,
  lines,
}: {
  text: string;
  lines: number;
}) {
  const count = formatCounted(lines, { one: "line", other: "lines" });
  return (
    <TextLine
      setting={AGENT_SETTINGS["every-session"]}
      detail={`${count}, added to the system prompt`}
    >
      <FilledText
        label="Text given to every session"
        text={text}
        fields={false}
      />
    </TextLine>
  );
}

export function AdditionLines({ additions }: SessionAdditions) {
  return additions.map(({ kind, parts }) => (
    <TextLine
      key={kind}
      setting={ADDITION_SETTINGS[kind]}
      detail={ADDITION_DETAILS[kind]}
    >
      {parts.map(({ place, text }) => (
        <div key={place} className="flex flex-col gap-1.5">
          <p className="text-note-muted">{PLACE_LABELS[place]}</p>
          <FilledText
            label={`${ADDITION_SETTINGS[kind].title}, ${PLACE_LABELS[place].toLowerCase()}`}
            text={text}
          />
        </div>
      ))}
    </TextLine>
  ));
}
