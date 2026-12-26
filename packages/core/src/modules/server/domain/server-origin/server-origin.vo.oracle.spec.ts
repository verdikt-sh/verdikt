import { ServerOriginVO } from "@repo/core/modules/server/domain/server-origin/server-origin.vo";
import { ServerAddressInvalidException } from "@repo/core/modules/server/domain/server/server.exceptions";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

interface Input {
  before: string;
  scheme: string;
  user: string;
  host: string;
  port: string;
  path: string;
}

type History = readonly Input[];

type Reading = { origin: string; host: string } | "refused";

const LOCAL = ["localhost", "127.0.0.1", "[::1]"];
const HOSTS = [
  ...LOCAL,
  "verdikt.example.com",
  "VERDIKT.Example.com",
  "localhost.example.com",
  "127.0.0.2",
  "",
];
const SCHEMES = ["", "https://", "HTTPS://", "http://", "ftp://", "a://"];
const PORTS = ["", ":8443", ":443", ":80"];
const USERS = ["", "ada:secret@"];
const PATHS = ["", "/", "/team/app", "?next=https://other.example.com", "#top"];
const SPACES = ["", " \n"];

const LAWS: Law[] = [
  {
    id: "https-or-this-device",
    statement:
      "an address is read over https, which one typed without a scheme takes, or over http on this device only, and refused otherwise",
    authority:
      'server GLOSSARY "Server address": "The https origin [...] with http accepted on this device only"; server-origin.vo.spec "reaches an address typed without a scheme over https"',
  },
  {
    id: "only-the-origin",
    statement:
      "what is kept is the origin and its host, with no path, query, user or password",
    authority:
      'server GLOSSARY "Server address": the origin; server-origin.vo.spec "keeps no user or password typed in the address"',
  },
];

function schemeOf({ scheme }: Input): string {
  return scheme === "" ? "https://" : scheme.toLowerCase();
}

function expectedOf(input: Input): Reading {
  const { host, port } = input;
  const scheme = schemeOf(input);
  const isRead =
    host !== "" &&
    (scheme === "https://" || (scheme === "http://" && LOCAL.includes(host)));
  if (!isRead) return "refused";
  const isDefault = port === (scheme === "https://" ? ":443" : ":80");
  const kept = `${host.toLowerCase()}${isDefault ? "" : port}`;
  return { origin: `${scheme}${kept}`, host: kept };
}

function observationsOf(name: string, reading: Reading): Observation[] {
  const isRead = reading !== "refused";
  return [
    { checkpoint: `is read ${name}`, value: isRead },
    ...(isRead ? [{ checkpoint: `kept of ${name}`, value: reading }] : []),
  ];
}

function addressOf(input: Input): string {
  const { before, scheme, user, host, port, path } = input;
  return `${before}${scheme}${user}${host}${port}${path}${before}`;
}

function readingOf(address: string): Reading {
  try {
    const { origin, host } = ServerOriginVO.parse(address);
    return { origin, host };
  } catch (error) {
    if (error instanceof ServerAddressInvalidException) return "refused";
    throw error;
  }
}

function driverWith(read: (address: string) => Reading): Driver<History> {
  return (inputs, observe) => {
    for (const input of inputs) {
      const address = addressOf(input);
      for (const { checkpoint, value } of observationsOf(
        JSON.stringify(address),
        read(address),
      )) {
        observe(checkpoint, value);
      }
    }
  };
}

const EVERY_INPUT: Input[] = SPACES.flatMap((before) =>
  SCHEMES.flatMap((scheme) =>
    USERS.flatMap((user) =>
      HOSTS.flatMap((host) =>
        PORTS.flatMap((port) =>
          PATHS.map((path) => ({ before, scheme, user, host, port, path })),
        ),
      ),
    ),
  ),
).filter(({ host, path }) => host !== "" || path === "");

const ORACLE: Oracle<History> = {
  name: "server origin",
  owns: [
    "packages/core/src/modules/server/domain/server-origin/server-origin.vo.ts",
  ],
  laws: LAWS,
  limits:
    "An address without a host is played without a path, since a URL reads what follows as its host. The words of a refusal are left to the specs.",
  checkpoints: {
    "is read *": "https-or-this-device",
    "kept of *": "only-the-origin",
  },
  histories: fc
    .record({
      before: fc.constantFrom(...SPACES),
      scheme: fc.constantFrom("", "https://", "http://", "ws://", "git+ssh://"),
      user: fc.constantFrom(...USERS),
      host: fc.oneof(fc.domain(), fc.constantFrom(...LOCAL)),
      port: fc.integer({ min: 1, max: 65_535 }).map((port) => `:${port}`),
      path: fc.webPath(),
    })
    .map((input) => [input]),
  constructed: { "every chosen address": EVERY_INPUT },
  model: (inputs) =>
    inputs.flatMap((input) =>
      observationsOf(JSON.stringify(addressOf(input)), expectedOf(input)),
    ),
  driver: driverWith(readingOf),
  reach: {
    states: ["refused", "https://", "http://"],
    classify: (inputs) =>
      inputs.map((input) =>
        expectedOf(input) === "refused" ? "refused" : schemeOf(input),
      ),
  },
  calibrations: [
    {
      name: "http accepted on any host",
      laws: ["https-or-this-device"],
      driver: driverWith((address) => {
        const url = URL.parse(address.trim());
        return url?.protocol === "http:"
          ? { origin: url.origin, host: url.host }
          : readingOf(address);
      }),
    },
    {
      name: "an origin that keeps its path",
      laws: ["only-the-origin"],
      driver: driverWith((address) => {
        const reading = readingOf(address);
        return reading === "refused"
          ? reading
          : { ...reading, origin: `${reading.origin}/` };
      }),
    },
  ],
};

oracleSuite(ORACLE);
