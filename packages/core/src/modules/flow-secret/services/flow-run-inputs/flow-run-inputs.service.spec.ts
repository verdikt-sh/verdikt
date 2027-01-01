import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { SecretFilePort } from "@repo/core/modules/flow-secret/adapters/secret-file/secret-file.port";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FLOW_RUN_INPUTS,
  FlowRunInputsService,
  RUN_INPUTS_FILE_PORT,
} from "@repo/core/modules/flow-secret/services/flow-run-inputs/flow-run-inputs.service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";
import { CoreShellEnvironmentModule } from "@repo/core/modules/shell-environment/shell-environment.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  InMemoryDatabaseDialectAdapter,
  InMemorySecretStoreAdapter,
  SECRET_STORE_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { afterEach, describe, expect, it, vi } from "vitest";

const RUN = "0190a3c2-7b1e-7c00-9000-000000000001";
const TOKEN = "lin_typed-at-launch";
const KEPT = {
  secrets: [{ name: "token", value: TOKEN }],
  originals: { flow_snapshot: `{"argument":"${TOKEN}"}` },
};

function keyring(): InMemorySecretStoreAdapter {
  return new InMemorySecretStoreAdapter({
    encrypt: (value) => Promise.resolve(value),
    decrypt: (value) => Promise.resolve(value),
  });
}

describe("FlowRunInputsService", () => {
  const modules: TestingModule[] = [];

  afterEach(async () => {
    await Promise.all(modules.splice(0).map((one) => one.close()));
  });

  async function boot(
    store: InMemorySecretStoreAdapter,
    platform: "darwin" | "linux" = "darwin",
  ): Promise<TestingModule> {
    const { module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      env: { VERDIKT_HOST_ADAPTERS: "fake" },
      imports: [
        CqrsModule.forRoot(),
        CoreShellEnvironmentModule,
        CoreFlowSecretModule,
      ],
      overrides: [{ provide: SECRET_STORE_PORT, useValue: store }],
    });
    vi.spyOn(module.get(CoreConfigService), "getHostPlatform").mockReturnValue(
      platform,
    );
    modules.push(module);
    return module;
  }

  it("keeps the secret values of a run in the keychain, masks them, forgets them with the run, and still masks them until Verdikt quits", async () => {
    const store = keyring();
    const first = await boot(store);
    await first.get(FlowRunInputsService).keep(RUN, KEPT);

    const read = await store.read(FLOW_RUN_INPUTS);
    expect(read.state === "kept" && read.value).toContain(TOKEN);
    const next = await boot(store);
    const inputs = next.get(FlowRunInputsService);
    await expect(inputs.valuesOf(RUN)).resolves.toEqual(KEPT);
    expect(next.get(SecretMaskService).text(`echo ${TOKEN}`)).toBe(
      "echo •••• token",
    );

    await inputs.forget(RUN);

    await expect(inputs.valuesOf(RUN)).resolves.toBeNull();
    expect(next.get(SecretMaskService).text(`echo ${TOKEN}`)).toBe("echo ••••");
    const after = await store.read(FLOW_RUN_INPUTS);
    expect(after.state === "kept" && after.value).not.toContain(TOKEN);
  });

  it("masks no value shorter than a secret may be, so a short one leaves text whole", async () => {
    const module = await boot(keyring());
    const inputs = module.get(FlowRunInputsService);

    await inputs.keep(RUN, {
      secrets: [{ name: "dry", value: "true" }],
      originals: {},
    });

    expect(module.get(SecretMaskService).text('{"dry":true}')).toBe(
      '{"dry":true}',
    );
    expect(inputs.maskWith([{ name: "dry", value: "true" }])("true")).toBe(
      "true",
    );
  });

  it("keeps them in a file only its owner reads on Linux without a keychain, and says so", async () => {
    const module = await boot(
      new InMemorySecretStoreAdapter({
        encrypt: () => Promise.resolve(null),
        decrypt: () => Promise.resolve(null),
      }),
      "linux",
    );
    const inputs = module.get(FlowRunInputsService);

    await inputs.keep(RUN, KEPT);

    await expect(inputs.place()).resolves.toBe("file");
    const file = module.get<symbol, SecretFilePort>(RUN_INPUTS_FILE_PORT, {
      strict: false,
    });
    await expect(file.read()).resolves.toContain(TOKEN);
    await expect(inputs.valuesOf(RUN)).resolves.toEqual(KEPT);
  });

  it("writes nothing over a keychain entry it cannot read, and keeps a run's values for this session", async () => {
    const locked = new InMemorySecretStoreAdapter({
      encrypt: (value) => Promise.resolve(value),
      decrypt: () => Promise.resolve(null),
    });
    await locked.write(FLOW_RUN_INPUTS, {
      value: "{}",
      signal: new AbortController().signal,
    });
    const inputs = (await boot(locked)).get(FlowRunInputsService);
    const write = vi.spyOn(locked, "write");

    await inputs.keep(RUN, KEPT);

    expect(write).not.toHaveBeenCalled();
    await expect(inputs.valuesOf(RUN)).resolves.toEqual(KEPT);
    await expect(inputs.place()).resolves.toBe("unreadable");
  });

  it("keeps the inputs of a holder beside those of the runs, until it is asked to forget them", async () => {
    const store = keyring();
    const first = (await boot(store)).get(FlowSecretService);
    await first.keepRunInputs(RUN, KEPT);

    await expect(first.keepInputs(RUN, { token: "second" })).resolves.toBe(
      true,
    );

    const next = (await boot(store)).get(FlowSecretService);
    await expect(next.keptInputs(RUN)).resolves.toEqual({
      state: "kept",
      values: { token: "second" },
    });
    await next.forgetKeptInputs(RUN);
    await expect(next.keptInputs(RUN)).resolves.toEqual({
      state: "kept",
      values: {},
    });
    await expect(next.runInputsOf(RUN)).resolves.toEqual(KEPT);
  });

  it("says a value the keychain refused is not kept, and writes it at the next try", async () => {
    const store = keyring();
    const inputs = (await boot(store)).get(FlowRunInputsService);
    vi.spyOn(store, "write").mockRejectedValueOnce(new Error("locked"));

    await expect(inputs.keep(RUN, KEPT)).resolves.toBe(false);
    await expect(inputs.valuesOf(RUN)).resolves.toEqual(KEPT);
    await expect(inputs.keep(RUN, KEPT)).resolves.toBe(true);

    const next = (await boot(store)).get(FlowRunInputsService);
    await expect(next.valuesOf(RUN)).resolves.toEqual(KEPT);
  });

  it("gives back the inputs of a holder that new ones could not replace", async () => {
    const store = keyring();
    const secrets = (await boot(store)).get(FlowSecretService);
    await secrets.keepInputs(RUN, { token: "first" });
    vi.spyOn(store, "write").mockRejectedValueOnce(new Error("locked"));

    await expect(secrets.keepInputs(RUN, { token: "second" })).resolves.toBe(
      false,
    );
    await expect(secrets.keptInputs(RUN)).resolves.toEqual({
      state: "kept",
      values: { token: "first" },
    });
  });

  it("tells inputs it cannot read from inputs that are not there, and keeps none it could lose", async () => {
    const store = keyring();
    vi.spyOn(store, "read").mockResolvedValue({ state: "unreadable" });
    const secrets = (await boot(store)).get(FlowSecretService);

    await expect(secrets.keptInputs(RUN)).resolves.toEqual({
      state: "unreadable",
    });
    await expect(secrets.keepInputs(RUN, { token: TOKEN })).resolves.toBe(
      false,
    );
    await expect(secrets.keptInputs(RUN)).resolves.toEqual({
      state: "unreadable",
    });
  });
});
