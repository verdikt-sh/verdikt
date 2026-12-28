import type { ListedSkillLevel } from "@repo/sdk";
import { Fragment, type RefObject } from "react";

import { FlowVersionBadge } from "~/components/flow-version-badge";
import {
  FieldList,
  FieldListGroup,
  FieldListOption,
} from "~/components/ui/field-list";
import { Kbd } from "~/components/ui/kbd";
import type { ListOptionProps } from "~/hooks/use-list-keys";
import { stepCountOf } from "~/lib/flow-node";
import { SKILL_LEVEL_TITLES } from "~/lib/skill-picks";
import {
  type MenuRow,
  type MenuSection,
  menuSectionsOf,
  type SkillCalling,
} from "~/lib/skill-tokens";

const INSERT_KEYS = [
  { key: "Enter", label: "↵" },
  { key: "Tab", label: "Tab" },
] as const;

export const SKILL_MENU_KEYS: readonly string[] = INSERT_KEYS.map(
  ({ key }) => key,
);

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

const SECTIONS: Record<
  MenuSection["of"],
  { title: string; level: ListedSkillLevel | null }
> = {
  flow: { title: "Flows", level: null },
  project: { title: SKILL_LEVEL_TITLES.project, level: "project" },
  personal: { title: SKILL_LEVEL_TITLES.personal, level: "personal" },
};

type SkillMenuProps = {
  id: string;
  rows: readonly MenuRow[];
  calling: SkillCalling | undefined;
  field: RefObject<HTMLElement | null>;
  at: () => DOMRect;
  optionProps: (index: number) => ListOptionProps;
  onClose: () => void;
};

function descriptionOf(row: MenuRow): string | null {
  if (row.kind === "skill") {
    return row.description;
  }
  const steps = stepCountOf(row.stepCount);
  return row.description === null ? steps : `${row.description} · ${steps}`;
}

export function SkillMenu({
  id,
  rows,
  calling,
  field,
  at,
  optionProps,
  onClose,
}: SkillMenuProps) {
  const sourceOf = (of: MenuSection["of"]): string | null => {
    const { level } = SECTIONS[of];
    const folders = level === null ? [] : (calling?.folders[level] ?? []);
    return folders.length === 0
      ? null
      : folders.map((folder) => `${folder}/`).join(", ");
  };
  const sections = menuSectionsOf(rows);
  return (
    <FieldList
      id={id}
      field={field}
      at={at}
      onClose={onClose}
      sideOffset={5}
      aria-label={sections[0]?.of === "flow" ? "Flows and skills" : "Skills"}
    >
      {sections.map((section, order) => (
        <FieldListGroup
          key={section.of}
          title={SECTIONS[section.of].title}
          source={sourceOf(section.of)}
          hint={order === 0 ? INSERT_HINT : null}
        >
          {section.rows.map(({ row, index }) => {
            const description = descriptionOf(row);
            return (
              <FieldListOption key={row.call} {...optionProps(index)}>
                <span className="shrink-0 font-mono text-row">{row.call}</span>
                {row.kind === "flow" ? <FlowVersionBadge flow={row} /> : null}
                {description === null ? null : (
                  <span className="min-w-0 truncate text-note-muted">
                    {description}
                  </span>
                )}
              </FieldListOption>
            );
          })}
        </FieldListGroup>
      ))}
    </FieldList>
  );
}
