import type { Skill } from "@repo/sdk";
import {
  Fragment,
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { LocalCopyBadge } from "~/components/local-copy-badge";
import { Kbd } from "~/components/ui/kbd";
import {
  PromptFieldDropHint,
  PromptFieldList,
  PromptFieldListHeader,
  PromptFieldMark,
  PromptFieldOption,
  PromptFieldRoot,
  PromptFieldTextarea,
  PromptFieldToken,
} from "~/components/ui/prompt-field";
import { pathsOf, withPaths } from "~/features/new-task/lib/dropped-paths";
import {
  type MenuFlow,
  type MenuRow,
  menuOf,
  type PromptEdit,
  type Segment,
  segmentsOf,
  SKILL_PREFIX,
  type SkillToken,
  tokenAt,
  withSkill,
} from "~/features/new-task/lib/skill-tokens";
import type { PathOfFile } from "~/lib/dropped-file";
import { stepCountOf } from "~/lib/flow-node";

type PromptFieldProps = {
  ref?: React.Ref<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  skills: readonly Skill[];
  flows: readonly MenuFlow[];
  onListOpen: () => void;
  pathOfFile: PathOfFile;
  onNoPath: () => void;
  placeholder: string;
  size?: "grow" | "fill";
  errorId?: string | null;
};

type Caret = { at: number | null; focused: boolean };

const INSERT_KEYS = [
  { key: "Enter", label: "↵" },
  { key: "Tab", label: "Tab" },
] as const;

const INSERT_HINT = (
  <>
    {INSERT_KEYS.map(({ key, label }, index) => (
      <Fragment key={key}>
        {index === 0 ? null : " or "}
        <Kbd>{label}</Kbd>
      </Fragment>
    ))}{" "}
    to insert
  </>
);

function descriptionOf(row: MenuRow): string | null {
  if (row.kind === "skill") {
    return row.description;
  }
  const steps = stepCountOf(row.stepCount);
  return row.description === null ? steps : `${row.description} · ${steps}`;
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

function isInsertKey(event: React.KeyboardEvent<HTMLTextAreaElement>): boolean {
  if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey) {
    return false;
  }
  if (event.metaKey || event.shiftKey) {
    return false;
  }
  return INSERT_KEYS.some(({ key }) => key === event.key);
}

export function PromptField({
  ref,
  value,
  onChange,
  skills,
  flows,
  onListOpen,
  pathOfFile,
  onNoPath,
  placeholder,
  size = "grow",
  errorId = null,
}: PromptFieldProps) {
  const listId = useId();
  const [caret, setCaret] = useState<Caret>({ at: null, focused: false });
  const [highlighted, setHighlighted] = useState(0);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const [fileOver, setFileOver] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const inserted = useRef<PromptEdit | null>(null);

  const token: SkillToken | null =
    caret.at === null ? null : tokenAt(value, caret.at);
  const rows = menuOf({ flows, skills, token });
  const flowRows = rows.filter((row) => row.kind === "flow").length;
  const open = caret.focused && rows.length > 0 && dismissedFor !== value;
  const active = rows.length === 0 ? 0 : highlighted % rows.length;
  const optionId = (index: number): string => `${listId}-option-${index}`;
  const segments = segmentsOf(value, {
    names: new Set([
      ...skills.map((skill) => skill.name),
      ...flows.filter((flow) => flow.launchable).map((flow) => flow.name),
    ]),
    token: open ? token : null,
  });

  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(
    ref,
    () => field.current,
    [],
  );

  const announceOpen = useEffectEvent(onListOpen);
  useEffect(() => {
    if (open) {
      announceOpen();
    }
  }, [open]);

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
    setHighlighted(0);
    setCaret({ at: edit.caret, focused: true });
    inserted.current = edit;
    onChange(edit.text);
  };

  const insert = (index: number): void => {
    const row = rows[index];
    if (token === null || row === undefined) {
      return;
    }
    apply(withSkill(value, { token, name: row.name }));
  };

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

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (!open) {
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : rows.length - 1;
      setHighlighted((active + step) % rows.length);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      setDismissedFor(value);
      return;
    }
    if (isInsertKey(event)) {
      event.preventDefault();
      insert(active);
    }
  };

  return (
    <PromptFieldRoot
      size={size}
      onDragEnter={onDragOver}
      onDragOver={onDragOver}
      onDragLeave={(event) => {
        const to = event.relatedTarget;
        if (!(to instanceof Node && event.currentTarget.contains(to))) {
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
        aria-label="Prompt"
        aria-autocomplete="list"
        aria-invalid={errorId === null ? undefined : true}
        aria-describedby={errorId ?? undefined}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? optionId(active) : undefined}
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          setHighlighted(0);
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
        onKeyDown={onKeyDown}
      />
      {open ? (
        <PromptFieldList
          id={listId}
          aria-label={flowRows > 0 ? "Flows and skills" : "Skills"}
        >
          {rows.map((row, index) => (
            <Fragment key={`${row.kind}:${row.name}`}>
              {index === 0 && row.kind === "flow" ? (
                <PromptFieldListHeader title="Flows" hint={INSERT_HINT} />
              ) : null}
              {index === flowRows && row.kind === "skill" ? (
                flowRows > 0 ? (
                  <PromptFieldListHeader title="Skills" />
                ) : (
                  <PromptFieldListHeader
                    title="Skills"
                    source=".claude/skills/"
                    hint={INSERT_HINT}
                  />
                )
              ) : null}
              <PromptFieldOption
                id={optionId(index)}
                label={`${SKILL_PREFIX}${row.name}`}
                description={descriptionOf(row)}
                badge={
                  row.kind === "flow" ? (
                    <LocalCopyBadge local={row.local} />
                  ) : null
                }
                selected={index === active}
                onMouseMove={(event) => {
                  if (event.movementX !== 0 || event.movementY !== 0) {
                    setHighlighted(index);
                  }
                }}
                onMouseDown={(event) => {
                  event.preventDefault();
                  insert(index);
                }}
              />
            </Fragment>
          ))}
        </PromptFieldList>
      ) : null}
      {fileOver ? (
        <PromptFieldDropHint
          title="Drop to insert its path"
          detail="The file is not copied: Claude reads it where it is."
        />
      ) : null}
    </PromptFieldRoot>
  );
}
