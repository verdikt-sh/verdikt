import { posix } from "node:path";

import { Injectable } from "@nestjs/common";
import type {
  LocalMcpServer,
  McpCode,
} from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

const OPTION_VALUE = /^-[^=]*=(?<value>.*)$/su;

const OPTION_WITH_PATH = /^-[A-Za-z](?<value>.*[./].*)$/su;

const BETWEEN_WORDS = /[\s"'`;&|()<>]+/u;

const ENV_FILE_OPTION = /^--env-file(?:-if-exists)?(?:=(?<value>.*))?$/su;

const ENV_FILE_NAME = /^\.env|\.env$/iu;

const CODE_ENDING =
  /\.(?:[cm]?[jt]sx?|node|wasm|py[cz]?|rb|pl|php|lua|sh|bash|zsh|fish|jar|exs?|so|dylib)$/iu;

const LOADED_ENDINGS = [
  ".js",
  ".node",
  ".ts",
  "/index.js",
  "/index.ts",
  "/__main__.py",
];

export interface McpCodeFile {
  path: string;
  code: McpCode;
  isEnvironment: boolean;
}

export interface McpCodePath {
  path: string;
  place: "worktree" | "checkout" | "device";
  isEnvironment: boolean;
  isExact: boolean;
  loadedAs: string[];
}

interface Written {
  name: string;
  by: "command" | "word" | "option";
}

@Injectable()
export class McpApprovalDomainService {
  public scriptOf({
    file,
    name,
  }: Pick<LocalMcpServer, "file" | "name">): string {
    return `${file}#${name}`;
  }

  public isServerOf(file: string, script: string): boolean {
    return script.startsWith(this.scriptOf({ file, name: "" }));
  }

  public codePathsOf(
    {
      command,
      args,
      origin,
      root,
    }: Pick<LocalMcpServer, "command" | "args" | "origin" | "root">,
    checkout: string,
  ): McpCodePath[] {
    const environment = this.environmentFilesOf(args);
    const written: Written[] = [
      { name: command, by: "command" },
      ...args.flatMap((arg) => this.namesIn(arg)),
      ...[...environment].map((name): Written => ({ name, by: "word" })),
    ];
    const folders = written
      .filter(({ name, by }) => by !== "command" && posix.isAbsolute(name))
      .map(({ name }) => name);
    const paths = new Map<string, McpCodePath>();
    for (const one of written) {
      const inRepo = this.pathOf(one, { checkout, environment });
      const onDevice =
        origin === "personal"
          ? this.devicePathsOf(one, { home: root, environment, folders })
          : [];
      for (const path of inRepo === null
        ? onDevice
        : inRepo.place === "checkout"
          ? [inRepo]
          : [inRepo, ...onDevice]) {
        const key = `${path.place}\n${path.path}`;
        paths.set(key, {
          ...path,
          isExact: path.isExact || paths.get(key)?.isExact === true,
        });
      }
    }
    return [...paths.values()];
  }

  public isThere({ code, isEnvironment }: McpCodeFile): boolean {
    return isEnvironment
      ? code.kind !== "missing" && code.kind !== "other"
      : code.kind === "file" ||
          code.kind === "hidden" ||
          code.kind === "unreadable";
  }

  public unreadableIn(files: readonly McpCodeFile[]): string[] {
    return files
      .filter(
        ({ code, isEnvironment }) =>
          code.kind === "unreadable" && !isEnvironment,
      )
      .map(({ path }) => path);
  }

  public textOf(
    { command, args, secrets }: LocalMcpServer,
    files: readonly McpCodeFile[],
  ): string {
    const notShown = files.flatMap((file) => {
      const reason = this.reasonNotShown(file);
      return reason === null ? [] : [`${file.path}, ${reason}`];
    });
    return [
      `command: ${JSON.stringify(command)}`,
      `args: ${JSON.stringify(args)}`,
      `secrets: ${JSON.stringify(secrets)}`,
      ...(notShown.length === 0
        ? []
        : [`not shown: ${JSON.stringify(notShown)}`]),
      "",
      ...files.flatMap(({ path, code, isEnvironment }) =>
        code.kind === "file" && !isEnvironment
          ? [`--- ${path}`, code.content]
          : [],
      ),
    ].join("\n");
  }

  private reasonNotShown({
    path,
    code,
    isEnvironment,
  }: McpCodeFile): string | null {
    if (
      isEnvironment ||
      (code.kind === "hidden" &&
        !CODE_ENDING.test(path) &&
        this.isEnvironmentName(code.target ?? ""))
    ) {
      return "an environment file, a change of it is not asked about";
    }
    if (code.kind === "unreadable") {
      return "unreadable";
    }
    if (code.kind !== "hidden") {
      return null;
    }
    const reason = {
      link:
        code.target === null
          ? "a symbolic link"
          : `a symbolic link to ${code.target}`,
      "too-big": "over 256 KiB",
      "not-text": "not UTF-8 text",
    }[code.why];
    return code.sha256 === null
      ? `${reason}, checked when the step starts`
      : `${reason}, sha256 ${code.sha256}`;
  }

  private isEnvironmentName(path: string): boolean {
    return ENV_FILE_NAME.test(posix.basename(path)) && !CODE_ENDING.test(path);
  }

  private environmentFilesOf(args: readonly string[]): Set<string> {
    const files = new Set<string>();
    for (const words of [
      args,
      ...args.map((arg) => arg.split(BETWEEN_WORDS)),
    ]) {
      for (const [at, word] of words.entries()) {
        const option = ENV_FILE_OPTION.exec(word);
        const value =
          option === null ? null : (option.groups?.value ?? words[at + 1]);
        if (value) {
          files.add(value);
        }
      }
    }
    return files;
  }

  private namesIn(arg: string): Written[] {
    return [arg, ...arg.split(BETWEEN_WORDS)].map((word) => {
      const value =
        OPTION_VALUE.exec(word)?.groups?.value ??
        OPTION_WITH_PATH.exec(word)?.groups?.value;
      return value === undefined
        ? { name: word, by: "word" }
        : { name: value, by: "option" };
    });
  }

  private devicePathsOf(
    { name, by }: Written,
    {
      home,
      environment,
      folders,
    }: {
      home: string;
      environment: ReadonlySet<string>;
      folders: readonly string[];
    },
  ): McpCodePath[] {
    if (name.includes("\0") || name.includes("://")) {
      return [];
    }
    const named = name.startsWith("~/")
      ? posix.join(home, name.slice(1))
      : name;
    if (!posix.isAbsolute(named)) {
      return CODE_ENDING.test(named) && !named.startsWith("-")
        ? folders.map((folder) => ({
            path: posix.join(folder, named),
            place: "device",
            isEnvironment: false,
            isExact: true,
            loadedAs: [],
          }))
        : [];
    }
    const path = posix.normalize(named).replace(/(?<=.)\/$/u, "");
    if (path === "/") {
      return [];
    }
    const isEnvironment =
      by !== "command" &&
      (environment.has(name) || this.isEnvironmentName(path));
    return [
      {
        path,
        place: "device",
        isEnvironment,
        isExact:
          isEnvironment ||
          by === "command" ||
          posix.extname(path) === "" ||
          CODE_ENDING.test(path),
        loadedAs: by === "command" || isEnvironment ? [] : this.loadedFor(path),
      },
    ];
  }

  private loadedFor(path: string): string[] {
    return LOADED_ENDINGS.map((ending) => posix.normalize(`${path}${ending}`));
  }

  private pathOf(
    { name, by }: Written,
    {
      checkout,
      environment,
    }: { checkout: string; environment: ReadonlySet<string> },
  ): McpCodePath | null {
    if (name === "" || name.startsWith("-") || name.includes("\0")) {
      return null;
    }
    if (name.includes("://")) {
      return null;
    }
    const normal = posix.normalize(name).replace(/(?<=.)\/$/u, "");
    const absolute = posix.isAbsolute(normal);
    const path = absolute ? posix.relative(checkout, normal) : normal;
    if (path === "" || path === "." || path.split("/")[0] === "..") {
      return null;
    }
    const isEnvironment =
      by !== "command" &&
      (environment.has(name) || this.isEnvironmentName(path));
    return {
      path,
      place: absolute ? "checkout" : "worktree",
      isEnvironment,
      isExact:
        isEnvironment ||
        by !== "option" ||
        posix.extname(path) === "" ||
        CODE_ENDING.test(path),
      loadedAs: by === "command" || isEnvironment ? [] : this.loadedFor(path),
    };
  }
}
