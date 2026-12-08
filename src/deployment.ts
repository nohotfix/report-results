import * as core from "@actions/core";

import { URL_MAX, VERSION_MAX } from "./constants.js";
import { gate } from "./gate.js";
import { assertComponentKey, ConfigError, optionalCommit, parseBool, requireEnvironment, requireToken, resolveApiUrl } from "./inputs.js";
import { requestWithRetry, type FetchFn } from "./transport.js";

/**
 * The deployment entry point (`uses: nohotfix/report-results/deployment@v1`): reports that a component
 * was deployed to an environment, via `POST /api/ci/deployments`. A deployment is an attributed claim made
 * by this pipeline's CI token; NoHotfix records it and never verifies it.
 *
 * Can't-fail-your-build: an `ignored` outcome (unknown environment, retired component, component limit)
 * is a warning and never fails the step, whatever `fail-on-error` says. Transport and configuration
 * problems warn by default and fail only with `fail-on-error: true` — the same gate as the results entry.
 */

const PREFIX = "NoHotfix deployment";

export interface DeploymentConfig {
  token: string;
  environment: string;
  component: string;
  version: string;
  commit: string | undefined;
  url: string | undefined;
  apiUrl: string;
  failOnError: boolean;
  dryRun: boolean;
}

/** The request body (`ReportDeploymentsRequestSchema`, contract §1). Absent optional fields are omitted. */
export interface DeploymentReport {
  environment: string;
  deployments: { component: string; version: string; commit?: string; url?: string }[];
}

export type DeploymentResultEntry =
  | { component: string; outcome: "recorded"; kind: "first_record" | "change"; previousVersion: string | null }
  | { component: string; outcome: "unchanged" }
  | { component: string; outcome: "ignored"; reason: string };

/** The 200 response (`DeploymentDispositionSchema`). */
export interface DeploymentDisposition {
  environment: { value: string; recognized: boolean };
  results: DeploymentResultEntry[];
}

export interface PingResult {
  ok: true;
  org: { slug: string; name: string };
  environment?: { value: string; recognized: boolean };
}

export function resolveDeploymentConfig(
  getInput: (name: string) => string,
  env: NodeJS.ProcessEnv,
  setSecret: (value: string) => void = core.setSecret,
): DeploymentConfig {
  const token = requireToken(getInput, setSecret);
  const environment = requireEnvironment(getInput);

  const component = getInput("component").trim();
  if (!component) throw new ConfigError("`component` is required — the key of the component you deployed (e.g. 'quote-api').");
  assertComponentKey(component);

  const version = (getInput("version").trim() || env.GITHUB_SHA || "").trim();
  if (!version) throw new ConfigError("Could not determine the version. Pass `version:` explicitly (outside GitHub Actions GITHUB_SHA is unset).");
  if (version.length > VERSION_MAX) throw new ConfigError(`\`version\` must be at most ${VERSION_MAX} characters.`);

  const commit = optionalCommit(getInput("commit").trim() || env.GITHUB_SHA);

  const url = getInput("url").trim() || defaultRunUrl(env);
  if (url !== undefined) {
    if (!/^https?:\/\//i.test(url)) throw new ConfigError("`url` must be an http(s) address.");
    if (url.length > URL_MAX) throw new ConfigError(`\`url\` must be at most ${URL_MAX} characters.`);
  }

  return {
    token,
    environment,
    component,
    version,
    commit,
    url,
    apiUrl: resolveApiUrl(getInput),
    failOnError: parseBool(getInput("fail-on-error")),
    dryRun: parseBool(getInput("dry-run")),
  };
}

/** The workflow run URL, when the GitHub Actions variables needed to build it are all present. */
export function defaultRunUrl(env: NodeJS.ProcessEnv): string | undefined {
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId } = env;
  if (!server || !repo || !runId) return undefined;
  return `${server.replace(/\/$/, "")}/${repo}/actions/runs/${runId}`;
}

export function buildDeploymentReport(cfg: DeploymentConfig): DeploymentReport {
  const deployment: DeploymentReport["deployments"][number] = { component: cfg.component, version: cfg.version };
  if (cfg.commit) deployment.commit = cfg.commit;
  if (cfg.url) deployment.url = cfg.url;
  return { environment: cfg.environment, deployments: [deployment] };
}

export interface DeploymentDeps {
  getInput: (name: string) => string;
  env: NodeJS.ProcessEnv;
  fetchImpl?: FetchFn;
}

export async function runDeployment(deps: DeploymentDeps = { getInput: (name) => core.getInput(name), env: process.env }): Promise<void> {
  let failOnError = false;
  try {
    const cfg = resolveDeploymentConfig(deps.getInput, deps.env);
    failOnError = cfg.failOnError;
    const fetchImpl = deps.fetchImpl ?? fetch;
    const report = buildDeploymentReport(cfg);

    if (cfg.dryRun) return await dryRun(cfg, report, fetchImpl);

    const res = await requestWithRetry<DeploymentDisposition>(
      {
        url: `${cfg.apiUrl}/api/ci/deployments`,
        method: "POST",
        token: cfg.token,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(report),
        label: "the deployment report",
      },
      fetchImpl,
    );
    if (!res.ok) return gate(failOnError, PREFIX, `${res.error.kind}: ${res.error.message}`);

    await publishDeployment(cfg, res.data);
  } catch (err) {
    if (err instanceof ConfigError) return gate(failOnError, PREFIX, err.message);
    // Unexpected internal error — gate it too (never hard-crash a customer's deploy job by default).
    return gate(failOnError, PREFIX, `unexpected error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Dry run: check the token and the environment with the ping, print the would-be body, send nothing. */
async function dryRun(cfg: DeploymentConfig, report: DeploymentReport, fetchImpl: FetchFn): Promise<void> {
  const res = await requestWithRetry<PingResult>(
    {
      url: `${cfg.apiUrl}/api/ci/ping?${new URLSearchParams({ environment: cfg.environment }).toString()}`,
      method: "GET",
      token: cfg.token,
      label: "the ping",
    },
    fetchImpl,
  );
  if (!res.ok) return gate(cfg.failOnError, PREFIX, `dry run: ${res.error.kind}: ${res.error.message}`);

  core.info(`${PREFIX} (dry run): token accepted for organisation '${res.data.org.name}'. Nothing was sent.`);
  core.info(`Would POST ${cfg.apiUrl}/api/ci/deployments with:\n${JSON.stringify(report, null, 2)}`);
  if (res.data.environment && !res.data.environment.recognized) {
    core.warning(`${PREFIX} (dry run): environment '${cfg.environment}' is not one your organisation manages; a real report would be ignored.`);
  }
}

/** Render the step summary for a deployment report. Pure, so it is unit-testable. */
export function renderDeploymentSummary(cfg: DeploymentConfig, entry: DeploymentResultEntry | undefined): string {
  const lines: string[] = ["## NoHotfix — reported deployment", ""];
  lines.push(`Component \`${cfg.component}\` · version \`${cfg.version}\` · environment \`${cfg.environment}\``);
  lines.push("");
  lines.push(`- **Outcome:** ${describeOutcome(entry)}`);
  lines.push("");
  lines.push("_A deployment is a claim attributed to this pipeline's CI token. NoHotfix records it; it does not verify what is deployed._");
  return lines.join("\n");
}

function describeOutcome(entry: DeploymentResultEntry | undefined): string {
  if (!entry) return "no result returned for this component";
  switch (entry.outcome) {
    case "recorded":
      return entry.kind === "first_record" ? "recorded (first record for this environment)" : `recorded (changed from \`${entry.previousVersion ?? "unknown"}\`)`;
    case "unchanged":
      return "unchanged (already at this version; nothing written)";
    case "ignored":
      return `ignored — ${entry.reason} (nothing written; this is not a failure)`;
  }
}

async function publishDeployment(cfg: DeploymentConfig, disposition: DeploymentDisposition): Promise<void> {
  const entry = disposition.results.find((r) => r.component.toLowerCase() === cfg.component.toLowerCase());
  const md = renderDeploymentSummary(cfg, entry);
  core.info(md);
  try {
    await core.summary.addRaw(md).write();
  } catch {
    // Summary file unavailable (e.g. local act runner) — the info log above is the fallback.
  }

  core.setOutput("outcome", entry?.outcome ?? "");
  core.setOutput("kind", entry?.outcome === "recorded" ? entry.kind : "");
  core.setOutput("previous-version", entry?.outcome === "recorded" ? (entry.previousVersion ?? "") : "");
  core.setOutput("reason", entry?.outcome === "ignored" ? entry.reason : "");
  core.setOutput("disposition-json", JSON.stringify(disposition));

  // An ignored outcome is honest, never an error: warn, and never fail — whatever fail-on-error says.
  if (entry?.outcome === "ignored") {
    core.warning(`${PREFIX}: '${cfg.component}' on '${cfg.environment}' was ignored (${entry.reason}). Nothing was recorded; the job is not failed.`);
  }
}
