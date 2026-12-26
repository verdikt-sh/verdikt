import type { FlowSummary, Skill } from "@repo/sdk";
import { CheckIcon, ChevronDown, SearchIcon } from "lucide-react";
import { useState } from "react";

import type { OfferedSkills } from "~/api/skill.queries";
import { ErrorLine } from "~/components/error-line";
import { Button } from "~/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "~/components/ui/input-group";
import {
  PickList,
  PickListLabel,
  PickListOption,
} from "~/components/ui/pick-list";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import { useListKeys } from "~/features/new-task/hooks/use-list-keys";
import {
  skillPickOf,
  foundSkills,
  SKILL_LEVEL_TITLES,
  skillValueOf,
} from "~/features/new-task/lib/skill-picks";
import { SKILL_PREFIX } from "~/features/new-task/lib/skill-tokens";
import { formatCounted } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

const FIND = "Find a skill";

const MORE = { one: "more skill", other: "more skills" };

const EDGE = 8;

const PICK_KEYS = ["Enter"];

function SkillNotes({
  skills: { loading, failed },
  none,
  typed,
  hidden,
}: {
  skills: OfferedSkills;
  none: boolean;
  typed: string;
  hidden: number;
}) {
  if (loading) {
    return (
      <p className="px-4 pt-1 pb-3 text-note-muted">
        {MESSAGES["FLOW_FORM.SKILLS_LOADING"].text}
      </p>
    );
  }
  if (failed) {
    return (
      <div className="px-4 pt-1 pb-3">
        <ErrorLine
          id="skills-error"
          text={MESSAGES["FLOW_FORM.SKILLS_NOT_LOADED"].text}
        />
      </div>
    );
  }
  if (none) {
    return (
      <p className="px-4 pt-1 pb-3 text-note-muted">
        {typed.trim() === "" ? "No skill to choose from." : "No skill matches."}
      </p>
    );
  }
  return hidden === 0 ? null : (
    <p className="px-4 pb-3 text-note-muted">
      {formatCounted(hidden, MORE)}. Type to find them.
    </p>
  );
}

function SkillList({
  skills,
  chosen,
  onPick,
  onClose,
}: {
  skills: OfferedSkills;
  chosen: Skill | null;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const { groups, hidden } = foundSkills(skills, typed);
  const values = groups.flatMap((group) => group.skills.map(skillValueOf));
  const chosenValue = chosen === null ? null : skillValueOf(chosen);
  const keys = useListKeys({
    keys: values,
    startsAtFirst: true,
    pickKeys: PICK_KEYS,
    onPick: (index) => {
      const value = values[index];
      if (value !== undefined) {
        onPick(value);
      }
    },
    onClose,
  });
  return (
    <div className="flex max-h-[inherit] min-h-0 flex-col">
      <div className="shrink-0 p-2 pb-1">
        <InputGroup variant="list">
          <InputGroupInput
            role="combobox"
            aria-label={FIND}
            aria-expanded
            aria-autocomplete="list"
            aria-controls={keys.listId}
            aria-activedescendant={keys.activeId}
            placeholder={FIND}
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              keys.reset();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.repeat) {
                event.preventDefault();
                return;
              }
              if (values.length > 0 || event.key === "Escape") {
                keys.onKeyDown(event);
              }
            }}
          />
          <InputGroupAddon>
            <SearchIcon aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
      </div>
      <div className="min-h-0 overflow-y-auto">
        <PickList
          id={keys.listId}
          aria-label="Skills"
          className="mx-1"
          onMouseDown={(event) => {
            event.preventDefault();
          }}
        >
          {groups.map(({ level, skills: listed }) => (
            <div
              key={level}
              role="group"
              aria-label={SKILL_LEVEL_TITLES[level]}
              className="not-first:mt-1.5"
            >
              <PickListLabel variant="group">
                {SKILL_LEVEL_TITLES[level]}
              </PickListLabel>
              {listed.map((skill) => {
                const value = skillValueOf(skill);
                return (
                  <PickListOption
                    key={value}
                    {...keys.optionProps(values.indexOf(value))}
                    aria-checked={value === chosenValue}
                    icon={null}
                    className="h-11"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate text-row">
                        {`${SKILL_PREFIX}${skill.name}`}
                      </span>
                      {value === chosenValue && (
                        <CheckIcon
                          aria-hidden="true"
                          className="ml-auto size-3.5 shrink-0 text-muted-foreground"
                        />
                      )}
                    </span>
                    {skill.description !== null && (
                      <span className="truncate text-note-muted">
                        {skill.description}
                      </span>
                    )}
                  </PickListOption>
                );
              })}
            </div>
          ))}
        </PickList>
        <SkillNotes
          skills={skills}
          none={values.length === 0}
          typed={typed}
          hidden={hidden}
        />
      </div>
    </div>
  );
}

export function SkillPicker({
  id,
  label,
  value,
  skills,
  flowLevel,
  onChoose,
  ...described
}: {
  id: string;
  label: string;
  value: string;
  skills: OfferedSkills;
  flowLevel: FlowSummary["level"];
  onChoose: (value: string) => void;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
}) {
  const [open, setOpen] = useState(false);
  const chosen = skillPickOf(value, { offered: skills, flowLevel });
  const name =
    chosen === null ? "Choose a skill" : `${SKILL_PREFIX}${chosen.name}`;
  const from =
    chosen?.sameNameElsewhere === true && chosen.skill !== null
      ? SKILL_LEVEL_TITLES[chosen.skill.level]
      : null;
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          skills.reread();
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          {...described}
          id={id}
          type="button"
          variant="outline"
          size="sm"
          className="max-w-full"
          aria-label={`${label}: ${name}${from === null ? "" : `, ${from}`}`}
        >
          <span className="truncate">{name}</span>
          {from !== null && (
            <span className="shrink-0 font-normal text-muted-foreground">
              {from}
            </span>
          )}
          <ChevronDown
            aria-hidden="true"
            data-icon="inline-end"
            className="size-3 opacity-60"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        size="skills"
        collisionPadding={EDGE}
        aria-label={label}
      >
        <SkillList
          skills={skills}
          chosen={chosen?.skill ?? null}
          onPick={(picked) => {
            onChoose(picked);
            setOpen(false);
          }}
          onClose={() => {
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
