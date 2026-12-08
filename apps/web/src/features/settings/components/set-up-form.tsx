import { useState } from "react";

import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { hostPlatform } from "~/lib/host";
import { pressesShortcut } from "~/lib/shortcut-keys";

type SetUpFormProps = {
  onContinue: (link: string) => void;
  pending: boolean;
  error: string | null;
};

const LINK_ERROR_ID = "set-up-link-error";

export function SetUpForm({ onContinue, pending, error }: SetUpFormProps) {
  const [link, setLink] = useState("");
  return (
    <div className="mt-8">
      <PageSection title="Set up a new organization">
        <Card size="list">
          <form
            aria-label="Set up a new organization"
            className="flex flex-col gap-3 p-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              onContinue(link);
            }}
          >
            <Field>
              <FieldLabel htmlFor="set-up-link">First admin link</FieldLabel>
              <Input
                id="set-up-link"
                type="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://verdikt.your-company.com/invite/…"
                aria-invalid={error !== null || undefined}
                aria-describedby={error === null ? undefined : LINK_ERROR_ID}
                value={link}
                onChange={(event) => {
                  setLink(event.target.value);
                }}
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
              />
              {error !== null && (
                <ErrorLine id={LINK_ERROR_ID} text={error} offline={false} />
              )}
            </Field>
            <div className="flex items-center justify-end gap-3">
              <span className="text-note-muted">
                Your server wrote this link in its logs when it first started.
              </span>
              <Button type="submit" size="sm" disabled={pending}>
                Continue
              </Button>
            </div>
          </form>
        </Card>
      </PageSection>
    </div>
  );
}
