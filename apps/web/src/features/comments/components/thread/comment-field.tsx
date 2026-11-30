import { useEffect, useImperativeHandle, useRef, useState } from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from "~/components/ui/input-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useHeldFocus } from "~/features/comments/hooks/use-held-focus";
import { useCommentViewActions } from "~/hooks/use-comment-view";
import { hostPlatform } from "~/lib/host";
import { pressesShortcut } from "~/lib/shortcut-keys";

type CommentFieldProps = {
  docKey: string;
  field: string;
  label: string;
  placeholder: string;
  submit: string;
  focusOnMount?: boolean;
  onSubmit: (body: string) => void;
  onCancel?: () => void;
  ref?: React.Ref<HTMLTextAreaElement | null>;
};

function keepFocus(event: React.MouseEvent): void {
  event.preventDefault();
}

export function CommentField({
  docKey,
  field,
  label,
  placeholder,
  submit,
  focusOnMount = false,
  onSubmit,
  onCancel,
  ref,
}: CommentFieldProps) {
  const { keepText, textOf } = useCommentViewActions();
  const [text, setText] = useState(() => textOf(docKey, field));
  const { focused, onFocus, onBlur } = useHeldFocus();
  const area = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(
    ref,
    () => area.current,
    [],
  );
  useEffect(() => {
    if (focusOnMount) area.current?.focus();
  }, [focusOnMount]);
  const ready = text.trim() !== "";
  const open = onCancel !== undefined || focused || text !== "";
  const change = (next: string) => {
    setText(next);
    keepText({ key: docKey, field, text: next });
  };
  const cancel = () => {
    if (onCancel === undefined) change("");
    else onCancel();
  };
  const send = () => {
    if (!ready) return;
    onSubmit(text.trim());
    change("");
  };
  return (
    <InputGroup>
      <InputGroupTextarea
        aria-label={label}
        rows={1}
        ref={area}
        value={text}
        placeholder={placeholder}
        className={`max-h-40 ${open ? "min-h-13" : "min-h-0"}`}
        onFocus={onFocus}
        onBlur={onBlur}
        onChange={(event) => {
          change(event.target.value);
        }}
        onKeyDown={(event) => {
          if (
            hostPlatform !== null &&
            pressesShortcut(event.nativeEvent, {
              id: "confirm",
              platform: hostPlatform,
            })
          ) {
            event.preventDefault();
            send();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.blur();
            cancel();
          }
        }}
      />
      {open ? (
        <InputGroupAddon align="block-end" className="justify-end">
          <div className="flex items-center gap-1">
            <Button
              variant="ghost-muted"
              size="xs"
              onMouseDown={keepFocus}
              onClick={cancel}
            >
              Cancel
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="xs"
                  aria-disabled={!ready || undefined}
                  onMouseDown={keepFocus}
                  onClick={send}
                >
                  {submit}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <span>{submit}</span>
                <ShortcutHint id="confirm" />
              </TooltipContent>
            </Tooltip>
          </div>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}
