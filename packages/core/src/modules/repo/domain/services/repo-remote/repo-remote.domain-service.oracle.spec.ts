import { RepoRemoteDomainService } from "@repo/core/modules/repo/domain/services/repo-remote/repo-remote.domain-service";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

interface Input {
  host: string;
  path: string;
}

type History = readonly Input[];

const NOWHERE = [
  "",
  "   ",
  "/Users/ada/app",
  "../app",
  "./app:old",
  "app",
  "file:///tmp/app.git",
  "file://server/share/app.git",
  "https://github.com",
  "https://github.com/",
  "https://github.com/.git",
  "https://example.com/%zz",
  "git@example.com:",
  "git@example.com:/",
  ":team/app",
];

const LAWS: Law[] = [
  {
    id: "one-remote-for-every-url",
    statement:
      "every URL a repository is cloned from names the same remote, its host in lowercase and its path as written",
    authority:
      'repo GLOSSARY "Repo remote": "the same for every clone of that repository whatever URL it was cloned from"',
  },
  {
    id: "no-remote-without-a-host",
    statement:
      "a folder, a file or an address without a host or a path names none",
    authority:
      'repo-remote.domain-service.spec "names no remote for %j, which is not on a host"',
  },
];

function urlsOf({ host, path }: Input): string[] {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return [
    ...[
      "https://",
      "HTTPS://",
      "https://ada@",
      "https://ada:se%40cret@",
      "ssh://git@",
      "git+ssh://git@",
      "git://",
      "x://",
    ].map((start) => `${start}${host}/${encoded}`),
    `ssh://git@${host}:22/${encoded}`,
    `git@${host}:${path}`,
    `git@${host}:/${path}`,
    `${host}:${path}`,
  ].flatMap((url) => [
    url,
    `${url}.git`,
    `${url}/`,
    `${url}.git/`,
    ` ${url}.git\n`,
  ]);
}

function nameOf(input: Input): string {
  return JSON.stringify(input);
}

function observationsOf(input: Input): Observation[] {
  const remote = `${input.host.toLowerCase()}/${input.path}`;
  return [
    {
      checkpoint: `remote ${nameOf(input)}`,
      value: urlsOf(input).map((url) => ({ url, remote })),
    },
  ];
}

type RemoteOf = (url: string) => string | null;

const remotes = new RepoRemoteDomainService();
const REMOTE_OF: RemoteOf = (url) => remotes.of(url);

function driverWith(remoteOf: RemoteOf): Driver<History> {
  return (inputs, observe) => {
    observe(
      "nowhere",
      NOWHERE.map((url) => ({ url, remote: remoteOf(url) })),
    );
    for (const input of inputs) {
      observe(
        `remote ${nameOf(input)}`,
        urlsOf(input).map((url) => ({ url, remote: remoteOf(url) })),
      );
    }
  };
}

const HOSTS = ["github.com", "GitHub.com", "gitlab.example.com", "git-hub.com"];
const PATHS = [
  "verdikt-sh/verdikt",
  "Verdikt-sh/Verdikt",
  "team/sub/app",
  "verdikt-sh/verdikt.github.io",
  "my team/app",
];
const ORACLE: Oracle<History> = {
  name: "repo remote",
  owns: [
    "packages/core/src/modules/repo/domain/services/repo-remote/repo-remote.domain-service.ts",
  ],
  laws: LAWS,
  limits:
    "A port is not part of a remote, and the case of a path is kept as written. A host by its IPv6 address is not played.",
  checkpoints: {
    "remote *": "one-remote-for-every-url",
    nowhere: "no-remote-without-a-host",
  },
  histories: fc
    .record({
      host: fc.oneof(fc.constantFrom(...HOSTS), fc.domain()),
      path: fc
        .array(fc.stringMatching(/^[a-zA-Z0-9_é][a-zA-Z0-9_é -]{0,8}[a-z]$/u), {
          minLength: 1,
          maxLength: 4,
        })
        .map((parts) => parts.join("/")),
    })
    .map((input) => [input]),
  constructed: {
    "every chosen repository": HOSTS.flatMap((host) =>
      PATHS.map((path) => ({ host, path })),
    ),
  },
  model: (inputs) => [
    {
      checkpoint: "nowhere",
      value: NOWHERE.map((url) => ({ url, remote: null })),
    },
    ...inputs.flatMap((input) => observationsOf(input)),
  ],
  driver: driverWith(REMOTE_OF),
  reach: {
    states: ["on GitHub", "on another host"],
    classify: (inputs) =>
      inputs.map((input) =>
        input.host.toLowerCase() === "github.com"
          ? "on GitHub"
          : "on another host",
      ),
  },
  calibrations: [
    {
      name: "a remote that keeps the case of its host",
      laws: ["one-remote-for-every-url"],
      driver: driverWith((url) =>
        url.includes("GitHub.com")
          ? (REMOTE_OF(url)?.replace("github", "GitHub") ?? null)
          : REMOTE_OF(url),
      ),
    },
    {
      name: "a folder named as a remote",
      laws: ["no-remote-without-a-host"],
      driver: driverWith((url) =>
        REMOTE_OF(url.replace("file://", "https://")),
      ),
    },
  ],
};

oracleSuite(ORACLE, { runs: 100 });
