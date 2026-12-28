import type { Skill } from "@repo/sdk";
import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { pathsOf, withPaths } from "~/components/flow-fields/dropped-paths";
import {
  SKILL_MENU_KEYS,
  SkillMenu,
} from "~/components/flow-fields/skill-menu";
import {
  PromptFieldDropHint,
  PromptFieldMark,
  PromptFieldRoot,
  PromptFieldTextarea,
  PromptFieldToken,
} from "~/components/ui/prompt-field";
import { useListKeys } from "~/hooks/use-list-keys";
import type { PathOfFile } from "~/lib/dropped-file";
import {
  callsOf,
  type MenuFlow,
  menuOf,
  type PromptEdit,
  type Segment,
  segmentsOf,
  SKILL_PREFIX,
  type SkillCalling,
  type SkillToken,
  tokenAt,
  withSkill,
} from "~/lib/skill-tokens";

type PromptFieldProps = {
  ref?: React.Ref<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  skills: readonly Skill[];
  flows: readonly MenuFlow[];
  calling?: SkillCalling | undefined;
  onListOpen: () => void;
  pathOfFile: PathOfFile;
  onNoPath: () => void;
  placeholder?: string | undefined;
  size?: "grow" | "fill";
  id?: string | undefined;
  "aria-label"?: string | undefined;
  "aria-describedby"?: string | undefined;
  "aria-invalid"?: true | undefined;
  "aria-required"?: true | undefined;
};

type Caret = { at: number | null; focused: boolean };

const MENU_INSET = 12;
const MENU_WIDTH = { narrowest: 320, widest: 440 } as const;

function menuPlaceIn(root: HTMLElement | null): DOMRect {
  const field = root?.getBoundingClientRect() ?? new DOMRect();
  const token =
    root
      ?.querySelector("[data-slot=prompt-field-token]")
      ?.getBoundingClientRect() ?? field;
  return new DOMRect(
    field.left + MENU_INSET,
    token.top,
    Math.min(
      Math.max(field.width - 2 * MENU_INSET, MENU_WIDTH.narrowest),
      MENU_WIDTH.widest,
    ),
    token.height,
  );
}

function carriesFiles(event: React.DragEvent): boolean {
  return event.dataTransfer.types.includes("Files");
}

function collapsedCaret(field: HTMLTextAreaElement): number | null {
  return field.selectionStart === field.selectionEnd
    ? field.selectionStart
    : null;
}

function MirrorWord({ text, name }: { text: string; name: string | null }) {
  return name === null ? (
    text
  ) : (
    <PromptFieldMark data-skill={name}>{text}</PromptFieldMark>
  );
}

function MirrorSegment({ segment }: { segment: Segment }) {
  switch (segment.kind) {
    case "text": {
      return segment.text;
    }
    case "skill": {
      return <MirrorWord text={segment.text} name={segment.name} />;
    }
    case "token": {
      return (
        <PromptFieldToken>
          <MirrorWord text={segment.text} name={segment.name} />
        </PromptFieldToken>
      );
    }
  }
}

export function PromptField({
  ref,
  value,
  onChange,
  skills,
  flows,
  calling,
  onListOpen,
  pathOfFile,
  onNoPath,
  placeholder,
  size = "grow",
  ...named
}: PromptFieldProps) {
  const [caret, setCaret] = useState<Caret>({ at: null, focused: false });
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const [fileOver, setFileOver] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const inserted = useRef<PromptEdit | null>(null);

  const sign = calling?.sign ?? SKILL_PREFIX;
  const token: SkillToken | null =
    caret.at === null ? null : tokenAt(value, { caret: caret.at, sign });
  const known = { flows, skills, sign };
  const rows = menuOf({ ...known, token });
  const asks = caret.focused && token !== null && dismissedFor !== value;
  const open = asks && rows.length > 0;
  const close = (): void => {
    setDismissedFor(value);
  };
  const segments = segmentsOf(value, {
    calls: callsOf(known),
    token: open ? token : null,
  });

  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(
    ref,
    () => field.current,
    [],
  );

  const announceOpen = useEffectEvent(onListOpen);
  useEffect(() => {
    if (asks) {
      announceOpen();
    }
  }, [asks]);

  useLayoutEffect(() => {
    const next = inserted.current;
    if (next?.text !== value) {
      return;
    }
    field.current?.setSelectionRange(next.caret, next.caret);
    inserted.current = null;
  }, [value]);

  const keepCaret = (target: HTMLTextAreaElement): void => {
    setCaret({ at: collapsedCaret(target), focused: true });
  };

  const apply = (edit: PromptEdit): void => {
    field.current?.focus();
    list.reset();
    setCaret({ at: edit.caret, focused: true });
    inserted.current = edit;
    onChange(edit.text);
  };

  const insert = (index: number): void => {
    const row = rows[index];
    if (token === null || row === undefined) {
      return;
    }
    apply(withSkill(value, { token, call: row.call }));
  };

  const list = useListKeys({
    keys: rows.map(({ call }) => call),
    startsAtFirst: true,
    pickKeys: SKILL_MENU_KEYS,
    onPick: insert,
    onClose: close,
  });

  const onDragOver = (event: React.DragEvent): void => {
    if (!carriesFiles(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setFileOver(true);
  };

  const onDrop = (event: React.DragEvent): void => {
    if (!carriesFiles(event)) {
      return;
    }
    event.preventDefault();
    setFileOver(false);
    const { paths, missing } = pathsOf(
      [...event.dataTransfer.files],
      pathOfFile,
    );
    if (missing > 0) {
      onNoPath();
    }
    if (paths.length > 0) {
      apply(withPaths(value, paths));
    }
  };

  return (
    <PromptFieldRoot
      ref={root}
      size={size}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={(event) => {
        const to = event.relatedTarget;
        const areas = [
          event.currentTarget,
          document.getElementById(list.listId),
        ];
        if (!(to instanceof Node && areas.some((area) => area?.contains(to)))) {
          setFileOver(false);
        }
      }}
      onDrop={onDrop}
    >
      <PromptFieldTextarea
        ref={field}
        mirror={segments.map((segment, index) => (
          <MirrorSegment key={index} segment={segment} />
        ))}
        {...named}
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-controls={open ? list.listId : undefined}
        aria-activedescendant={open ? list.activeId : undefined}
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          list.reset();
          keepCaret(event.target);
          onChange(event.target.value);
        }}
        onSelect={(event) => {
          keepCaret(event.currentTarget);
        }}
        onFocus={(event) => {
          keepCaret(event.currentTarget);
        }}
        onBlur={() => {
          setCaret({ at: null, focused: false });
        }}
        onKeyDown={open ? list.onKeyDown : undefined}
      />
      {open ? (
        <SkillMenu
          id={list.listId}
          rows={rows}
          calling={calling}
          field={field}
          at={() => menuPlaceIn(root.current)}
          optionProps={list.optionProps}
          onClose={close}
        />
      ) : null}
      {fileOver ? (
        <PromptFieldDropHint
          title="Drop to insert its path"
          detail="The file is not copied: the agent reads it where it is."
        />
      ) : null}
    </PromptFieldRoot>
  );
}
