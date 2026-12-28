import {
  type CommandPlan,
  type CommandRunner,
  type InputAt,
  planned,
  type RunnerInput,
} from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { DARK_THEMES, LIGHT_THEMES } from "@repo/sdk/themes";

type Theme = InputAt<"preference.pickTheme">["theme"];

const MODES = ["system", "light", "dark"] as const;
const THEMES: readonly Theme[] = [...LIGHT_THEMES, ...DARK_THEMES].filter(
  (theme) => !MODES.some((mode) => mode === theme),
);

export class PreferenceThemeRunner implements CommandRunner<"preference theme"> {
  public plan({
    words,
  }: RunnerInput<"preference theme">): Promise<CommandPlan> {
    const about = { title: words.theme };
    const mode = MODES.find((known) => known === words.theme);
    if (mode !== undefined) {
      return Promise.resolve({
        kind: "do",
        calls: [
          planned("preference.set", {
            input: { name: "theme", value: mode },
            about,
          }),
        ],
      });
    }
    const theme = THEMES.find((known) => known === words.theme);
    if (theme === undefined) {
      return Promise.reject(
        mistyped(
          `There is no theme "${words.theme}". There are: ${[...MODES, ...THEMES].join(", ")}.`,
          "verdikt preference list",
        ),
      );
    }
    return Promise.resolve({
      kind: "do",
      calls: [planned("preference.pickTheme", { input: { theme }, about })],
    });
  }
}
