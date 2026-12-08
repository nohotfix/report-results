import * as core from "@actions/core";

import { COMMIT_MAX, COMPONENT_KEY_PATTERN, DEFAULT_API_BASE_URL, ENVIRONMENT_MAX } from "./constants.js";

export interface ResolvedConfig {
  token: string;
  junit: string;
  environment: string;
  /** Optional attribution: the commit the results were produced from. Undefined when none resolves. */
  commit: string | undefined;
  /** Optional attribution: the component these tests belong to. */
  component: string | undefined;
  apiUrl: string;
  /** Explicit override; when absent the key is content-addressed per file (see idempotency.ts). */
  idempotencyKeyOverride: string | undefined;
  failOnError: boolean;
}

/** Thrown for a misconfiguration the user must fix (missing required input, unsupported auth). */
export class ConfigError extends Error {}

/**
 * Resolve + validate the Action inputs against the workflow environment. Reads from a provided
 * `env`/`getInput` pair so it is unit-testable without the real Actions runtime.
 */
export function resolveConfig(
  getInput: (name: string) => string,
  env: NodeJS.ProcessEnv,
  setSecret: (value: string) => void = core.setSecret,
): ResolvedConfig {
  const token = requireToken(getInput, setSecret);

  const junit = getInput("junit").trim();
  if (!junit) throw new ConfigError("`junit` is required — pass the path or glob to your JUnit report(s).");

  // Results match an open run by ci_key + environment, so the environment is never defaulted silently.
  const environment = requireEnvironment(getInput);

  // Commit is optional attribution: a batch without one is still accepted, never dropped.
  const commit = optionalCommit(getInput("commit").trim() || env.GITHUB_SHA);

  const component = optionalComponent(getInput("component"));

  const auth = (getInput("auth").trim() || "token").toLowerCase();
  if (auth !== "token") {
    throw new ConfigError(`Unsupported auth mode '${auth}'. Only 'token' is supported in this version (OIDC is a future option).`);
  }

  const apiUrl = resolveApiUrl(getInput);
  const idempotencyKeyOverride = getInput("idempotency-key").trim() || undefined;
  const failOnError = parseBool(getInput("fail-on-error"));

  return { token, junit, environment, commit, component, apiUrl, idempotencyKeyOverride, failOnError };
}

// ── Helpers shared with the deployment entry (deployment.ts) ─────────────────────────────────────

export function requireToken(getInput: (name: string) => string, setSecret: (value: string) => void): string {
  const token = getInput("token").trim();
  if (!token) throw new ConfigError("`token` is required — store your NoHotfix CI token as a secret and pass it as `token`.");
  setSecret(token);
  return token;
}

export function requireEnvironment(getInput: (name: string) => string): string {
  const environment = getInput("environment").trim();
  if (!environment) throw new ConfigError("`environment` is required (e.g. 'production') — it is never defaulted.");
  if (environment.length > ENVIRONMENT_MAX) throw new ConfigError(`\`environment\` must be at most ${ENVIRONMENT_MAX} characters.`);
  return environment;
}

export function optionalCommit(raw: string | undefined): string | undefined {
  const commit = (raw ?? "").trim();
  if (!commit) return undefined;
  if (commit.length > COMMIT_MAX) throw new ConfigError(`\`commit\` must be at most ${COMMIT_MAX} characters.`);
  return commit;
}

export function optionalComponent(raw: string): string | undefined {
  const component = raw.trim();
  if (!component) return undefined;
  assertComponentKey(component);
  return component;
}

export function assertComponentKey(component: string): void {
  if (!COMPONENT_KEY_PATTERN.test(component)) {
    throw new ConfigError(`\`component\` '${component}' is not a valid component key — use letters, digits, '.', '_' or '-' (1–100 characters).`);
  }
}

export function resolveApiUrl(getInput: (name: string) => string): string {
  return stripTrailingSlash(getInput("api-url").trim() || DEFAULT_API_BASE_URL);
}

export function parseBool(raw: string): boolean {
  return raw.trim().toLowerCase() === "true";
}

function stripTrailingSlash(url: string): string {
  return url.endsWith("/") ? url.slice(0, -1) : url;
}
