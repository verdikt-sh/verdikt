import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { DataPathName } from "@repo/core/libs/paths/data-path";
import {
  type CompatibilityOverride,
  type ReleaseChannel,
  type CoreEnvironmentKey,
  type CoreEnvironmentVariables,
  DEFAULT_OPEN_BINS,
  type HostPlatform,
  hostPlatformOf,
  isLogLevel,
  type LogLevel,
} from "@repo/core/modules/config/config.config";

const BYTES_PER_GIGABYTE = 1_000_000_000;

function rawSetting(config: ConfigService, name: string): unknown {
  return config.get(name);
}

@Injectable()
export class CoreConfigService extends ConfigService<CoreEnvironmentVariables> {
  public isProduction(): boolean {
    const nodeEnv = this.get("NODE_ENV", { infer: true });
    return nodeEnv === undefined || nodeEnv === "production";
  }

  public getLogLevel(): LogLevel | null {
    const level = this.get("LOG_LEVEL", { infer: true });
    return isLogLevel(level) ? level : null;
  }

  public getPort(): number {
    return Number(this.get("PORT", { infer: true }) ?? 3000);
  }

  public getDatabaseUrl(): string {
    return this.readRequired("DATABASE_URL");
  }

  public getTrustedProxies(): false | number | string[] {
    const raw = this.get("TRUSTED_PROXIES", { infer: true })?.trim() ?? "";
    if (raw === "") {
      return false;
    }
    if (/^\d+$/.test(raw)) {
      return Number(raw);
    }
    return raw
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry !== "");
  }

  public getAppVersion(): string {
    return this.get("VERDIKT_APP_VERSION", { infer: true }) ?? "0.0.0";
  }

  public getReleaseChannel(): ReleaseChannel {
    return this.get("VERDIKT_APP_CHANNEL", { infer: true }) ?? "dev";
  }

  public getSqlitePath(): string {
    return this.readRequired("VERDIKT_DB_PATH");
  }

  public findSqlitePath(): string | null {
    const raw = this.get("VERDIKT_DB_PATH", { infer: true })?.trim() ?? "";
    return raw === "" ? null : raw;
  }

  public findDataFolder(): string | null {
    const database = this.findSqlitePath();
    return database === null ? null : dirname(database);
  }

  public hasDataFolder(): boolean {
    return this.findSqlitePath() !== null;
  }

  public dataPath(name: DataPathName): string {
    return join(dirname(this.getSqlitePath()), name);
  }

  public getLogsDir(): string | null {
    return this.readOptional("VERDIKT_LOGS_DIR");
  }

  public getUserConfigDir(): string {
    return this.readOptional("XDG_CONFIG_HOME") ?? join(homedir(), ".config");
  }

  public getHostPlatform(): HostPlatform {
    return hostPlatformOf(process.platform);
  }

  public getAdapterMode(): "native" | "fake" {
    return this.get("VERDIKT_HOST_ADAPTERS", { infer: true }) ?? "native";
  }

  public getHostStart(): "app" | "restart" {
    return this.get("VERDIKT_HOST_START", { infer: true }) ?? "app";
  }

  public getShellEnvironmentMode(): "read" | "skip" {
    return this.get("VERDIKT_SHELL_ENV", { infer: true }) ?? "skip";
  }

  public getFirstLaunchMode(): "ask" | "skip" {
    return this.get("VERDIKT_FIRST_LAUNCH", { infer: true }) ?? "ask";
  }

  public getOpenBin(): string {
    return (
      this.get("VERDIKT_OPEN_BIN", { infer: true }) ??
      DEFAULT_OPEN_BINS[this.getHostPlatform()]
    );
  }

  public getFakeTeamCount(): number | null {
    return this.get("VERDIKT_FAKE_TEAM", { infer: true }) ?? null;
  }

  public findSetting(name: string): string | null {
    const raw = rawSetting(this, name);
    const value = typeof raw === "string" ? raw.trim() : "";
    return value === "" ? null : value;
  }

  public getConversationsMaxBytes(): number {
    const gigabytes =
      this.get("VERDIKT_CONVERSATIONS_MAX_GB", { infer: true }) ?? 20;
    return Math.floor(gigabytes * BYTES_PER_GIGABYTE);
  }

  public getDiskAlert(): boolean {
    return this.get("VERDIKT_DISK_ALERT", { infer: true }) !== "off";
  }

  public getPublicUrl(): string {
    return this.readRequired("VERDIKT_PUBLIC_URL");
  }

  public getOrganizationName(): string {
    return this.readRequired("VERDIKT_ORGANIZATION_NAME");
  }

  public getAgentCommandExecutable(): string | null {
    return (
      this.get("VERDIKT_AGENT_COMMAND_EXECUTABLE", { infer: true }) ?? null
    );
  }

  public getCommandClient(): string | null {
    return this.get("VERDIKT_COMMAND_CLIENT", { infer: true }) ?? null;
  }

  public getCompatibilityOverride(): CompatibilityOverride {
    return {
      protocol: this.readCount("VERDIKT_COMPAT_PROTOCOL"),
      minAppProtocol: this.readCount("VERDIKT_COMPAT_MIN_APP_PROTOCOL"),
      minAppVersion:
        this.get("VERDIKT_COMPAT_MIN_APP_VERSION", { infer: true }) ?? null,
    };
  }

  private readCount(
    key: "VERDIKT_COMPAT_PROTOCOL" | "VERDIKT_COMPAT_MIN_APP_PROTOCOL",
  ): number | null {
    const raw: unknown = this.get(key, { infer: true });
    if (raw === undefined || raw === null || raw === "") {
      return null;
    }
    return Number(raw);
  }

  private readOptional(key: CoreEnvironmentKey): string | null {
    return this.findSetting(key);
  }

  private readRequired(key: CoreEnvironmentKey): string {
    const value = this.readOptional(key);
    if (value === null) {
      throw new Error(
        `Environment variable ${key} is required but has no value`,
      );
    }
    return value;
  }
}
