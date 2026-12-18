import {
  type ReactNode,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { INLINE_CODE_CHIP } from "~/components/ui/inline-code";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupMirroredTextarea,
} from "~/components/ui/input-group";
import { useHeldFocus } from "~/features/comments/hooks/use-held-focus";
import {
  type SourcePiece,
  sourcePieces,
} from "~/features/comments/lib/inline-markdown";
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
  cancelButton?: boolean;
  onSubmit: (body: string) => void;
  onCancel?: () => void;
  ref?: React.Ref<HTMLTextAreaElement | null>;
};

const TYPED_STYLE: Readonly<Record<SourcePiece["kind"], string>> = {
  text: "",
  marker: "text-muted-foreground",
  code: `${INLINE_CODE_CHIP} box-decoration-clone`,
  strong: "[text-shadow:0.03em_0_0_currentColor]",
  em: "italic",
  del: "line-through",
  link: "underline underline-offset-2",
};

function typed(pieces: readonly SourcePiece[]): ReactNode[] {
  return pieces.map((piece, index) => {
    const key = `${index}`;
    if (piece.kind === "text") return piece.text;
    return (
      <span key={key} className={TYPED_STYLE[piece.kind]}>
        {"text" in piece ? piece.text : typed(piece.children)}
      </span>
    );
  });
}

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
  cancelButton = true,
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
  const mirror = typed(sourcePieces(text));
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
      <InputGroupMirroredTextarea
        mirror={mirror}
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
            {cancelButton ? (
              <Button
                variant="ghost-muted"
                size="xs"
                onMouseDown={keepFocus}
                onClick={cancel}
              >
                Cancel
              </Button>
            ) : null}
            <Button
              size="xs"
              aria-label={submit}
              aria-keyshortcuts="Meta+Enter"
              aria-disabled={!ready || undefined}
              onMouseDown={keepFocus}
              onClick={send}
            >
              {submit}
              <ShortcutHint id="confirm" tone="on-primary" className="ml-0.5" />
            </Button>
          </div>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}
