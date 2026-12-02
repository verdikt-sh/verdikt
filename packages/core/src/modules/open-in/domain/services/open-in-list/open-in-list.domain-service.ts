import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { OPEN_IN_CATALOG } from "@repo/core/modules/open-in/domain/open-in/open-in.catalog";
import type {
  LaunchTarget,
  OpenInApp,
  OpenInAppKind,
  OpenInCatalog,
  OpenInEntry,
  OpenInItem,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";

const KIND_ORDER: readonly OpenInAppKind[] = ["editor", "finder", "terminal"];

@Injectable()
export class OpenInListDomainService {
  public constructor(
    @Inject(OPEN_IN_CATALOG) private readonly catalog: OpenInCatalog,
  ) {}

  public merge(
    stored: readonly OpenInEntry[],
    detected: readonly string[] | null,
  ): OpenInItem[] {
    const shown = this.shownApps(stored, detected);
    const rows = stored.flatMap((entry) => this.toItem(entry, shown));
    const listed = new Set(stored.map((entry) => entry.id));
    const added = this.inDefaultOrder(
      this.catalog.apps.filter(
        (app) => shown.has(app.id) && !listed.has(app.id),
      ),
    ).map((app) => ({
      id: app.id,
      kind: app.kind,
      name: app.name,
      hidden: false,
    }));
    return [...rows, ...added];
  }

  public toStored(
    items: readonly OpenInItem[],
    stored: readonly OpenInEntry[],
  ): OpenInEntry[] {
    const ids = new Set(items.map((item) => item.id));
    if (ids.size !== items.length) {
      throw new ArgumentInvalidException("an item of the list appears twice");
    }
    const next = items.map((item) => this.toEntry(item));
    stored.forEach((entry, index) => {
      if (entry.kind === "app" && !ids.has(entry.id)) {
        next.splice(Math.min(index, next.length), 0, entry);
      }
    });
    return next;
  }

  public targetOf(
    stored: readonly OpenInEntry[],
    itemId: string,
  ): LaunchTarget | null {
    const command = stored.find(
      (entry) => entry.kind === "command" && entry.id === itemId,
    );
    if (command?.kind === "command") {
      return {
        id: command.id,
        kind: "command",
        name: command.name,
        command: command.command,
      };
    }
    return this.findApp(itemId);
  }

  public defaultEditor(items: readonly OpenInItem[]): LaunchTarget {
    const first = items.find(
      (item) =>
        item.kind === "command" || (item.kind === "editor" && !item.hidden),
    );
    if (first?.kind === "command") {
      return first;
    }
    return (
      (first === undefined ? null : this.findApp(first.id)) ??
      this.catalog.fileManager
    );
  }

  private findApp(id: string): OpenInApp | null {
    return this.catalog.apps.find((app) => app.id === id) ?? null;
  }

  private inDefaultOrder(apps: readonly OpenInApp[]): OpenInApp[] {
    return KIND_ORDER.flatMap((kind) =>
      apps.filter((app) => app.kind === kind),
    );
  }

  private shownApps(
    stored: readonly OpenInEntry[],
    detected: readonly string[] | null,
  ): Set<string> {
    if (detected === null) {
      return new Set([
        this.catalog.fileManager.id,
        ...stored.filter((entry) => entry.kind === "app").map(({ id }) => id),
      ]);
    }
    return new Set(detected);
  }

  private toItem(entry: OpenInEntry, shown: Set<string>): OpenInItem[] {
    if (entry.kind === "command") {
      return [
        {
          id: entry.id,
          kind: "command",
          name: entry.name,
          command: entry.command,
        },
      ];
    }
    const app = this.findApp(entry.id);
    if (app === null || !shown.has(app.id)) {
      return [];
    }
    return [
      { id: app.id, kind: app.kind, name: app.name, hidden: entry.hidden },
    ];
  }

  private toEntry(item: OpenInItem): OpenInEntry {
    const app = this.findApp(item.id);
    if (item.kind === "command") {
      if (app !== null) {
        throw new ArgumentInvalidException(
          "a custom command cannot take the id of an app",
        );
      }
      return {
        kind: "command",
        id: item.id,
        name: item.name,
        command: item.command,
      };
    }
    if (app?.kind !== item.kind) {
      throw new ArgumentInvalidException(
        "an app of the list is not one Verdikt knows",
      );
    }
    return { kind: "app", id: app.id, hidden: item.hidden };
  }
}
