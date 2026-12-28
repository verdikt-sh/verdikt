import { X } from "lucide-react";
import { type ReactNode, useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { UploadingSpinner } from "~/components/uploading-spinner";
import type { AccountSignIn } from "~/hooks/use-account-sign-ins";
import { signInFailureText } from "~/lib/agent-accounts";

type AccountSignInRowProps = {
  title: string;
  icon?: ReactNode;
  signIn: AccountSignIn;
  onBegin: () => void;
  onCancel: () => void;
  onCopyLink: (withCode: boolean) => void;
  onCode: (code: string) => void;
};

function focusWhenLost(button: HTMLButtonElement | null): void {
  if (document.activeElement === document.body) {
    button?.focus();
  }
}

function focusField(field: HTMLInputElement | null): void {
  field?.focus();
}

export function AccountSignInRow({
  title,
  icon,
  signIn,
  onBegin,
  onCancel,
  onCopyLink,
  onCode,
}: AccountSignInRowProps) {
  const [entering, setEntering] = useState(false);
  const { failure, link } = signIn;
  const takesCode = link !== null && link.manualUrl !== null;
  return (
    <div
      role="group"
      aria-label={title}
      className="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-1.5 py-2"
    >
      {icon}
      <div className="min-w-0 flex-[1_1_12rem]">
        <div className="truncate text-item">{title}</div>
        {failure === null ? (
          <div className="mt-0.5 text-item-detail-muted">
            Finish in your browser.{" "}
            <Button
              variant="inline-link"
              size="inline"
              disabled={link === null}
              onClick={() => {
                onCopyLink(entering);
              }}
            >
              Copy the link
            </Button>
            {takesCode && (
              <>
                {" · "}
                <Button
                  variant="inline-link"
                  size="inline"
                  aria-expanded={entering}
                  onClick={() => {
                    setEntering(true);
                  }}
                >
                  Enter a code
                </Button>
              </>
            )}
          </div>
        ) : (
          <div role="alert" className="mt-0.5 text-row text-destructive-ink">
            {signInFailureText(failure)}
          </div>
        )}
      </div>
      {failure === null ? (
        <div className="flex shrink-0 items-center gap-2">
          <span role="status" className="sr-only">
            Waiting for the browser
          </span>
          <UploadingSpinner className="size-3.5 text-muted-foreground" />
          <Button
            ref={focusWhenLost}
            variant="outline"
            size="sm"
            onClick={onCancel}
          >
            Cancel
          </Button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEntering(false);
              onBegin();
            }}
          >
            Try again
          </Button>
          <Button
            variant="ghost-muted"
            size="icon-sm"
            aria-label="Dismiss"
            onClick={onCancel}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      )}
      {failure === null && entering && <CodeForm onCode={onCode} />}
    </div>
  );
}

function CodeForm({ onCode }: { onCode: (code: string) => void }) {
  const [code, setCode] = useState("");
  const typed = code.trim();
  return (
    <form
      className="flex basis-full items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (typed !== "") {
          onCode(typed);
        }
      }}
    >
      <Input
        ref={focusField}
        className="h-7 max-w-72"
        aria-label="Sign-in code"
        placeholder="Paste the code"
        autoComplete="off"
        spellCheck={false}
        value={code}
        onChange={(event) => {
          setCode(event.target.value);
        }}
      />
      <Button type="submit" variant="outline" size="sm">
        Continue
      </Button>
    </form>
  );
}
