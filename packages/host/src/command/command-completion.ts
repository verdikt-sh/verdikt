import type {
  CommandEntry,
  CommandTree,
} from "@repo/host/command/command-tree";

export const COMPLETION_SHELLS = ["zsh", "bash", "fish"] as const;

export type CompletionShell = (typeof COMPLETION_SHELLS)[number];

interface Choice {
  readonly word: string;
  readonly help: string;
}

interface NounChoices {
  readonly noun: string;
  readonly verbs: readonly Choice[];
}

interface OptionChoices {
  readonly name: string;
  readonly options: readonly Choice[];
}

const COMMANDS = "verdikt verdikt-beta verdikt-test verdikt-dev";
const JSON_OPTION: Choice = {
  word: "--json",
  help: "Print data instead of text",
};
const HELP_OPTION: Choice = { word: "--help", help: "Say how to use it" };

export function isCompletionShell(word: string): word is CompletionShell {
  return COMPLETION_SHELLS.some((shell) => shell === word);
}

function quoted(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}

function fishQuoted(text: string): string {
  return `'${text.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
}

function described({ word, help }: Choice): string {
  return quoted(help === "" ? word : `${word}:${help}`);
}

export class CommandCompletion {
  private readonly nouns: readonly NounChoices[];
  private readonly options: readonly OptionChoices[];

  public constructor(private readonly tree: CommandTree) {
    this.nouns = [...tree.nouns].map((noun) => ({
      noun,
      verbs: tree
        .verbsOf(noun)
        .flatMap(({ verb, card }) =>
          verb === null ? [] : [{ word: verb, help: card.help }],
        ),
    }));
    this.options = tree.entries.map((entry) => ({
      name: entry.name,
      options: this.optionsOf(entry),
    }));
  }

  public scriptOf(shell: CompletionShell): string {
    if (shell === "zsh") {
      return this.zsh();
    }
    return shell === "bash" ? this.bash() : this.fish();
  }

  private optionsOf({ card }: CommandEntry): Choice[] {
    return [
      ...Object.entries(card.options ?? {}).map(([name, { help }]) => ({
        word: `--${name}`,
        help,
      })),
      ...(card.takes ?? []).map((name) => ({ word: `--${name}`, help: "" })),
      JSON_OPTION,
      HELP_OPTION,
    ];
  }

  private nounHelp(noun: string): string {
    const verbs = this.tree.verbsOf(noun);
    const [only] = verbs;
    return only?.verb === null && verbs.length === 1
      ? only.card.help
      : verbs.flatMap(({ verb }) => verb ?? []).join(", ");
  }

  private zsh(): string {
    return [
      `#compdef ${COMMANDS}`,
      "_verdikt() {",
      "  local -a choices",
      '  if (( CURRENT > 2 )) && [[ "${words[2]}" == help ]]; then',
      '    words=("${words[1]}" "${(@)words[3,-1]}")',
      "    (( CURRENT-- ))",
      "  fi",
      "  if (( CURRENT == 2 )); then",
      `    choices=(${this.nouns.map(({ noun }) => described({ word: noun, help: this.nounHelp(noun) })).join(" ")})`,
      "    _describe 'command' choices",
      "    return",
      "  fi",
      "  if (( CURRENT == 3 )); then",
      '    case "${words[2]}" in',
      ...this.nouns
        .filter(({ verbs }) => verbs.length > 0)
        .map(
          ({ noun, verbs }) =>
            `      ${noun}) choices=(${verbs.map(described).join(" ")}) ;;`,
        ),
      "    esac",
      "    if (( ${#choices} )); then",
      "      _describe 'command' choices",
      "      return",
      "    fi",
      "  fi",
      '  if [[ "${words[CURRENT]}" == -* ]]; then',
      '    case "${words[2]} ${words[3]}" in',
      ...this.options.map(
        ({ name, options }) =>
          `      ${this.patternOf(name)}) choices=(${options.map(described).join(" ")}) ;;`,
      ),
      "    esac",
      "    _describe 'option' choices",
      "    return",
      "  fi",
      "  _files",
      "}",
      'if [ "${funcstack[1]}" = "_verdikt" ]; then',
      '  _verdikt "$@"',
      "else",
      `  compdef _verdikt ${COMMANDS}`,
      "fi",
    ].join("\n");
  }

  private bash(): string {
    const words = (choices: readonly Choice[]): string =>
      quoted(choices.map(({ word }) => word).join(" "));
    return [
      "_verdikt() {",
      '  local word="${COMP_WORDS[COMP_CWORD]}" choices="" at=$COMP_CWORD',
      '  local -a said=("${COMP_WORDS[@]}")',
      '  if [ "$at" -gt 1 ] && [ "${said[1]}" = help ]; then',
      '    said=("${said[0]}" "${said[@]:2}")',
      "    at=$((at - 1))",
      "  fi",
      '  if [ "$at" -eq 1 ]; then',
      `    choices=${quoted(this.nouns.map(({ noun }) => noun).join(" "))}`,
      '  elif [ "$at" -eq 2 ]; then',
      '    case "${said[1]}" in',
      ...this.nouns
        .filter(({ verbs }) => verbs.length > 0)
        .map(({ noun, verbs }) => `      ${noun}) choices=${words(verbs)} ;;`),
      "    esac",
      "  fi",
      '  if [ -z "$choices" ]; then',
      '    case "$word" in',
      "      -*)",
      '        case "${said[1]} ${said[2]}" in',
      ...this.options.map(
        ({ name, options }) =>
          `          ${this.patternOf(name)}) choices=${words(options)} ;;`,
      ),
      "        esac",
      "        ;;",
      "    esac",
      "  fi",
      '  COMPREPLY=($(compgen -W "$choices" -- "$word"))',
      "}",
      `complete -o default -F _verdikt ${COMMANDS}`,
    ].join("\n");
  }

  private fish(): string {
    const lines = COMMANDS.split(" ").flatMap((command, at) =>
      at === 0 ? [] : [`complete -c ${command} -w verdikt`],
    );
    return [
      "function __verdikt_after",
      "  set -l said (commandline -opc)",
      "  set -e said[1]",
      '  test "$said" = "$argv"',
      "end",
      "function __verdikt_in",
      "  set -l said (commandline -opc)",
      "  set -e said[1]",
      '  string match -q -- "$argv *" "$said "',
      "end",
      ...lines,
      ...["", " help"].flatMap((after) => [
        ...this.nouns.map(
          ({ noun }) =>
            `complete -c verdikt -f -n '__verdikt_after${after}' -a ${noun} -d ${fishQuoted(this.nounHelp(noun))}`,
        ),
        ...this.nouns.flatMap(({ noun, verbs }) =>
          verbs.map(
            ({ word, help }) =>
              `complete -c verdikt -f -n '__verdikt_after${after} ${noun}' -a ${word} -d ${fishQuoted(help)}`,
          ),
        ),
      ]),
      ...this.options.flatMap(({ name, options }) =>
        options.map(
          ({ word, help }) =>
            `complete -c verdikt -n '__verdikt_in ${name}' -l ${word.slice(2)}${help === "" ? "" : ` -d ${fishQuoted(help)}`}`,
        ),
      ),
    ].join("\n");
  }

  private patternOf(name: string): string {
    return name.includes(" ") ? `'${name}'` : `'${name} '*`;
  }
}
