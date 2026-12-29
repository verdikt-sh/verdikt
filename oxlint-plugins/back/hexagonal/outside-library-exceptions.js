export const codeLanguage = /^(?:zod|reflect-metadata|@nestjs\/.+)$/;

export const libraryExceptions = [
  {
    library: /^kysely$/,
    files:
      /^packages\/core\/src\/modules\/[^/]+\/(?:services|mappers|queries)\/(?!.*\.port\.ts$)/,
    adr: "0017",
  },
  {
    library: /^kysely$/,
    files:
      /^packages\/core\/src\/(?:modules\/database\/(?:database\.(?:service|module)|adapters\/database-dialect\/database-dialect\.port)|libs\/ddd\/mapper\.interface)\.ts$/,
    adr: "0017",
  },
  {
    library: /^kysely$/,
    files: /^packages\/host\/src\/(?:host\.module|test-agents)\.ts$/,
    adr: "0017",
  },
  {
    library: /^kysely$/,
    files: /^apps\/server\/src\/libs\/postgres\//,
    adr: "0325",
  },
  {
    library: /^better-auth$/,
    files: /^apps\/server\/src\/auth\/database\/auth-database\.port\.ts$/,
    adr: "0325",
  },
  {
    library: /^@orpc\/client$/,
    files: /^packages\/core\/src\/libs\/process\/message-port\.ts$/,
    adr: "0336",
  },
  {
    library: /^yaml$/,
    files: /^packages\/core\/src\/libs\/yaml\/yaml\.ts$/,
    adr: "0336",
  },
  {
    library: /^@orpc\//,
    files: /^packages\/host\/src\/rpc\//,
    adr: "0005",
  },
  {
    library: /^@orpc\//,
    files:
      /^packages\/host\/src\/command\/(?:command-failure|command-plan|host-procedures)\.ts$/,
    adr: "0336",
  },
  {
    library: /^@orpc\//,
    files: /^apps\/server\/src\/(?:rpc|access)\//,
    adr: "0030",
  },
  {
    library: /^@orpc\/server$/,
    files: /^apps\/server\/src\/auth\/sign-in(?:-origin|\.middleware)\.ts$/,
    adr: "0336",
  },
  {
    library: /^express$/,
    files:
      /^apps\/server\/src\/.+\.(?:controller|middleware|filter|response)\.ts$/,
    adr: "0336",
  },
  {
    library: /^ws$/,
    files: /^apps\/server\/src\/sync\/poke\/poke\.gateway\.ts$/,
    adr: "0093",
  },
];
