import { useState } from "react";

import { Button } from "~/components/ui/button";
import { FieldLine, FormFoot } from "~/features/settings/components/field-line";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { hostPlatform } from "~/lib/host";
import { pressesShortcut } from "~/lib/shortcut-keys";

type LinkFormProps = {
  onContinue: (link: string) => void;
  pending: boolean;
  error: string | null;
};

export function LinkForm({ onContinue, pending, error }: LinkFormProps) {
  const [link, setLink] = useState("");
  return (
    <SettingGroup
      title="Use a link"
      note="to join, or to set up a new organization"
    >
      <form
        aria-label="Use a link"
        className="divide-y divide-border/60"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onContinue(link);
        }}
      >
        <FieldLine
          id="access-link"
          label="Invitation or first admin link"
          type="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://verdikt.your-company.com/invite/…"
          value={link}
          onChange={setLink}
          onKeyDown={(event) => {
            if (
              hostPlatform !== null &&
              !pending &&
              pressesShortcut(event.nativeEvent, {
                id: "confirm",
                platform: hostPlatform,
              })
            ) {
              event.preventDefault();
              onContinue(link);
            }
          }}
          error={error === null ? null : { text: error, offline: false }}
        />
        <FormFoot note="A new server writes its first admin link in its logs.">
          <Button type="submit" size="sm" variant="outline" disabled={pending}>
            Continue
          </Button>
        </FormFoot>
      </form>
    </SettingGroup>
  );
}
