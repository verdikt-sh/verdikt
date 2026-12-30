import type { DynamicModule, Type } from "@nestjs/common";
import { CoreAutomationModule } from "@repo/core/modules/automation/automation.module";
import { CoreNotificationModule } from "@repo/core/modules/notification/notification.module";
import type { NotifierDelegates } from "@repo/core/modules/notification/notification.service";

export const SILENT_DELEGATES: NotifierDelegates = {
  notify: () => Promise.resolve(),
  test: () => Promise.resolve("unknown" as const),
  openSystemSettings: () => Promise.resolve(),
  clear: () => Promise.resolve(),
  permission: () => "unknown" as const,
};

function isDynamic(imported: unknown): imported is DynamicModule {
  return (
    typeof imported === "object" && imported !== null && "module" in imported
  );
}

function declaredImports(module: unknown): unknown[] {
  const declared: unknown =
    typeof module === "function"
      ? Reflect.getMetadata("imports", module)
      : undefined;
  return Array.isArray(declared) ? Array.from<unknown>(declared) : [];
}

function reached(imports: readonly unknown[], seen: Set<unknown>): void {
  for (const imported of imports) {
    const dynamic = isDynamic(imported) ? imported : null;
    const module = dynamic === null ? imported : dynamic.module;
    if (!seen.has(module)) {
      seen.add(module);
      reached([...declaredImports(module), ...(dynamic?.imports ?? [])], seen);
    }
  }
}

export function silentNotificationsFor(
  imports: readonly (Type | DynamicModule)[],
): DynamicModule[] {
  const modules = new Set<unknown>();
  reached(imports, modules);
  return modules.has(CoreAutomationModule) &&
    !modules.has(CoreNotificationModule)
    ? [
        CoreNotificationModule.forRoot({
          notifier: SILENT_DELEGATES,
          presence: () => Promise.resolve(null),
          sayStorageAlert: () => ({
            title: "",
            deadline: null,
            consequence: "",
          }),
        }),
      ]
    : [];
}
