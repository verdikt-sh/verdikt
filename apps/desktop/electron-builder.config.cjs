const channels = require("./channels.json");
const version = require("./package.json").version;

const testBuild = process.env.VERDIKT_TEST_BUILD === "1";
const channelName =
  process.env.VERDIKT_CHANNEL ?? (testBuild ? "test" : "stable");
const channel = new Map(Object.entries(channels)).get(channelName);
if (channel === undefined) {
  throw new Error(
    `unknown VERDIKT_CHANNEL "${channelName}", expected one of: ${Object.keys(channels).join(", ")}`,
  );
}
if (channelName === "test" && !testBuild) {
  throw new Error(
    "the test channel needs VERDIKT_TEST_BUILD=1: a distributable build is never of this channel",
  );
}
const developerId = !testBuild && Boolean(process.env.CSC_LINK);
const notarizes =
  Boolean(
    process.env.APPLE_API_KEY &&
    process.env.APPLE_API_KEY_ID &&
    process.env.APPLE_API_ISSUER,
  ) ||
  Boolean(
    process.env.APPLE_ID &&
    process.env.APPLE_APP_SPECIFIC_PASSWORD &&
    process.env.APPLE_TEAM_ID,
  );
const updateFeed = developerId
  ? [
      {
        provider: "generic",
        url: "https://github.com/verdikt-sh/verdikt/releases/latest/download",
        channel: channelName === "beta" ? "beta" : "latest",
      },
    ]
  : null;
const executableName = channel.productName.toLowerCase().replaceAll(" ", "-");
const artifactName = `${channel.productName.replaceAll(" ", "-")}-\${version}-\${arch}.\${ext}`;
const arch = process.env.VERDIKT_TARGET_ARCH ?? process.arch;

module.exports = {
  appId: channel.appId,
  productName: channel.productName,
  extraMetadata: {
    productName: channel.productName,
    homepage: "https://github.com/verdikt-sh/verdikt",
    desktopName: `${executableName}.desktop`,
  },
  protocols: [{ name: channel.productName, schemes: [channel.scheme] }],
  copyright: "Copyright © Verdikt contributors",
  directories: {
    output: channelName === "stable" ? "release" : `release/${channelName}`,
    buildResources: "build",
  },
  files: [
    "package.json",
    "dist/**/*",
    "!dist/**/*.map",
    "!dist/THIRD_PARTY_NOTICES.txt",
    ...(testBuild ? [] : ["!dist/host/test-agents.mjs"]),
  ],
  extraResources: [
    { from: "dist/THIRD_PARTY_NOTICES.txt", to: "THIRD_PARTY_NOTICES.txt" },
  ],
  asar: true,
  asarUnpack: ["dist/host/node_modules/**"],
  npmRebuild: false,
  nodeGypRebuild: false,
  buildDependenciesFromSource: false,
  electronLanguages: ["en"],
  electronFuses: {
    runAsNode: true,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: testBuild,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
    resetAdHocDarwinSignature: true,
  },
  mac: {
    category: "public.app-category.developer-tools",
    ...(developerId ? {} : { identity: "-" }),
    artifactName,
    target: [
      { target: "dmg", arch: [arch] },
      { target: "zip", arch: [arch] },
    ],
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: "build/entitlements.mac.plist",
    entitlementsInherit: "build/entitlements.mac.plist",
    notarize: developerId && notarizes,
    publish: updateFeed,
  },
  dmg: {
    writeUpdateInfo: false,
  },
  linux: {
    category: "Development",
    executableName,
    artifactName,
    icon: "build/icon.png",
    synopsis: "Runs coding agents on your machine",
    description:
      "Verdikt runs coding agents on your machine, one worktree per task, and shares their work with your organisation.",
    target: [{ target: "deb", arch: [arch] }],
    syncDesktopName: true,
    desktop: {
      entry: {
        StartupWMClass: executableName,
      },
    },
  },
  deb: {
    packageName: executableName,
    packageCategory: "devel",
    maintainer: "Verdikt contributors",
    fpm: ["--version", version.replace("-", "~")],
  },
  publish: null,
};
