import type { StartSecret, TriggerTool } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import { ToolField } from "~/components/tool-fields/tool-field";
import { Badge } from "~/components/ui/badge";
import { FieldGroup } from "~/components/ui/field";
import { askedInputsOf } from "~/features/automations/lib/trigger-draft";
import type { FormValues } from "~/lib/flow-form";
import { MESSAGES } from "~/lib/messages";
import { valueOf } from "~/lib/tool-values";

type TriggerValuesProps = {
  tool: TriggerTool;
  values: FormValues;
  errors: FormValues;
  idOf: (input: string) => string;
  onChange: (input: string, value: string) => void;
};

const SECRET_STATES = {
  device: { badge: null, text: "Found in Settings › Secrets" },
  shell: { badge: null, text: "Found in your shell" },
  "env-file": { badge: null, text: "Found in .env" },
  limited: {
    badge: "Not for this tool",
    text: "Kept, but this tool may not read it.",
  },
  missing: {
    badge: "Missing",
    text: "The tool cannot look before it is there.",
  },
  unreadable: { badge: "Unreadable", text: MESSAGES["SECRET.UNREADABLE"].text },
} as const satisfies Record<
  StartSecret["found"],
  { badge: string | null; text: string }
>;

function SecretRow({ secret: { name, found } }: { secret: StartSecret }) {
  const { badge, text } = SECRET_STATES[found];
  return (
    <li className="flex flex-wrap items-center gap-2">
      <span className="font-mono text-row">{name}</span>
      {badge !== null && <Badge variant="destructive">{badge}</Badge>}
      <span className="text-note-muted">{text}</span>
      {badge !== null && (
        <Link
          to="/settings/secrets"
          aria-label={`Set ${name} in Settings › Secrets`}
          className="rounded-sm text-note-muted underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          Settings › Secrets
        </Link>
      )}
    </li>
  );
}

export function TriggerValues({
  tool,
  values,
  errors,
  idOf,
  onChange,
}: TriggerValuesProps) {
  const inputs = askedInputsOf(tool);
  if (inputs.length === 0 && tool.secrets.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-5 rounded-lg border p-4">
      {inputs.length > 0 && (
        <div>
          <p className="mb-3 text-note-muted">
            What <span className="font-mono">{tool.name}</span> looks for
          </p>
          <FieldGroup>
            <div className="grid items-start gap-x-3 gap-y-5 *:last:odd:col-span-full @md/field-group:grid-cols-2">
              {inputs.map((input) => (
                <ToolField
                  key={input.name}
                  id={idOf(input.name)}
                  input={input}
                  value={valueOf(input, values)}
                  leftEmpty={false}
                  error={errors[input.name] ?? null}
                  repo={null}
                  onChange={(value) => {
                    onChange(input.name, value);
                  }}
                />
              ))}
            </div>
          </FieldGroup>
          <p className="mt-3 text-note-muted">
            Not a place for a key: these values are kept as you type them, on
            your organization’s server too when you have one.
          </p>
        </div>
      )}
      {tool.secrets.length > 0 && (
        <ul aria-label="Secrets of this tool" className="flex flex-col gap-2">
          {tool.secrets.map((secret) => (
            <SecretRow key={secret.name} secret={secret} />
          ))}
        </ul>
      )}
    </div>
  );
}
