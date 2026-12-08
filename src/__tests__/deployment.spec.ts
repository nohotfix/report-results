import { beforeEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_API_BASE_URL } from "../constants.js";
import { buildDeploymentReport, defaultRunUrl, resolveDeploymentConfig, runDeployment } from "../deployment.js";
import { ConfigError } from "../inputs.js";

// Make retry backoff instant.
vi.mock("node:timers/promises", () => ({ setTimeout: () => Promise.resolve() }));

const h = vi.hoisted(() => {
  const write = vi.fn(async () => {});
  return { setOutput: vi.fn(), info: vi.fn(), warning: vi.fn(), setFailed: vi.fn(), setSecret: vi.fn(), write, addRaw: vi.fn(() => ({ write })) };
});

vi.mock("@actions/core", () => ({
  setOutput: h.setOutput,
  info: h.info,
  warning: h.warning,
  setFailed: h.setFailed,
  setSecret: h.setSecret,
  getInput: () => "",
  summary: { addRaw: h.addRaw },
}));

function inputsFrom(map: Record<string, string>): (name: string) => string {
  return (name) => map[name] ?? "";
}

const base = { token: "nhfci_secret", environment: "staging", component: "quote-api", "api-url": "https://api.test" };
const ghEnv = { GITHUB_SHA: "9f8e7d6c5b4a", GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "acme/quote-api", GITHUB_RUN_ID: "123" };

function jsonResponse(status: number, body: unknown): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const recorded = {
  environment: { value: "staging", recognized: true },
  results: [{ component: "quote-api", outcome: "recorded", kind: "change", previousVersion: "v2.4.0" }],
};
const ignored = {
  environment: { value: "nowhere", recognized: false },
  results: [{ component: "quote-api", outcome: "ignored", reason: "unknown_environment" }],
};

function output(name: string): unknown {
  return h.setOutput.mock.calls.find((c) => c[0] === name)?.[1];
}

beforeEach(() => {
  for (const fn of [h.setOutput, h.info, h.warning, h.setFailed, h.setSecret, h.write, h.addRaw]) fn.mockClear();
});

describe("resolveDeploymentConfig", () => {
  it("defaults version and commit to GITHUB_SHA and url to the workflow run URL", () => {
    const cfg = resolveDeploymentConfig(inputsFrom(base), ghEnv, () => {});
    expect(cfg.version).toBe("9f8e7d6c5b4a");
    expect(cfg.commit).toBe("9f8e7d6c5b4a");
    expect(cfg.url).toBe("https://github.com/acme/quote-api/actions/runs/123");
  });

  it("prefers explicit version, commit and url inputs", () => {
    const cfg = resolveDeploymentConfig(inputsFrom({ ...base, version: "v2.5.0", commit: "abc", url: "https://deploy.example/1" }), ghEnv, () => {});
    expect(cfg).toMatchObject({ version: "v2.5.0", commit: "abc", url: "https://deploy.example/1" });
  });

  it("omits commit and url when they cannot be resolved, but requires a version", () => {
    const cfg = resolveDeploymentConfig(inputsFrom({ ...base, version: "v1" }), {}, () => {});
    expect(cfg.commit).toBeUndefined();
    expect(cfg.url).toBeUndefined();
    expect(buildDeploymentReport(cfg)).toEqual({ environment: "staging", deployments: [{ component: "quote-api", version: "v1" }] });
    expect(() => resolveDeploymentConfig(inputsFrom(base), {}, () => {})).toThrow(/version/);
  });

  it("requires token, environment and component, and validates the component key", () => {
    expect(() => resolveDeploymentConfig(inputsFrom({ ...base, token: "" }), ghEnv, () => {})).toThrow(/token/);
    expect(() => resolveDeploymentConfig(inputsFrom({ ...base, environment: "" }), ghEnv, () => {})).toThrow(/environment/);
    expect(() => resolveDeploymentConfig(inputsFrom({ ...base, component: "" }), ghEnv, () => {})).toThrow(/component/);
    expect(() => resolveDeploymentConfig(inputsFrom({ ...base, component: "quote api" }), ghEnv, () => {})).toThrow(ConfigError);
  });

  it("rejects a non-http url, defaults api-url and masks the token", () => {
    expect(() => resolveDeploymentConfig(inputsFrom({ ...base, url: "ftp://x" }), ghEnv, () => {})).toThrow(/url/);
    const setSecret = vi.fn();
    const cfg = resolveDeploymentConfig(inputsFrom({ token: "t", environment: "e", component: "c" }), ghEnv, setSecret);
    expect(cfg.apiUrl).toBe(DEFAULT_API_BASE_URL);
    expect(setSecret).toHaveBeenCalledWith("t");
  });

  it("builds no run URL when a GitHub variable is missing", () => {
    expect(defaultRunUrl({ GITHUB_SERVER_URL: "https://github.com", GITHUB_REPOSITORY: "a/b" })).toBeUndefined();
  });
});

describe("runDeployment", () => {
  it("posts the report and sets outputs for a recorded change", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, recorded));
    await runDeployment({ getInput: inputsFrom({ ...base, version: "v2.5.0" }), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.test/api/ci/deployments");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["authorization"]).toBe("Bearer nhfci_secret");
    expect(JSON.parse(init.body as string)).toEqual({
      environment: "staging",
      deployments: [{ component: "quote-api", version: "v2.5.0", commit: "9f8e7d6c5b4a", url: "https://github.com/acme/quote-api/actions/runs/123" }],
    });
    expect(output("outcome")).toBe("recorded");
    expect(output("kind")).toBe("change");
    expect(output("previous-version")).toBe("v2.4.0");
    expect(JSON.parse(output("disposition-json") as string)).toEqual(recorded);
    expect(h.setFailed).not.toHaveBeenCalled();
  });

  it("dry run calls only the ping, with the environment, and sends nothing", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, org: { slug: "acme", name: "Acme" }, environment: { value: "staging", recognized: true } }));
    await runDeployment({ getInput: inputsFrom({ ...base, "dry-run": "true" }), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.pathname).toBe("/api/ci/ping");
    expect(parsed.searchParams.get("environment")).toBe("staging");
    expect(init.method).toBe("GET");
    expect(h.setOutput).not.toHaveBeenCalled();
    expect(h.warning).not.toHaveBeenCalled();
  });

  it("dry run warns when the environment is not recognised", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, org: { slug: "acme", name: "Acme" }, environment: { value: "nowhere", recognized: false } }));
    await runDeployment({ getInput: inputsFrom({ ...base, environment: "nowhere", "dry-run": "true" }), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(h.warning).toHaveBeenCalledWith(expect.stringMatching(/not one your organisation manages/));
    expect(h.setFailed).not.toHaveBeenCalled();
  });

  it("an ignored outcome warns and never fails the step, even with fail-on-error", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, ignored));
    await runDeployment({ getInput: inputsFrom({ ...base, environment: "nowhere", "fail-on-error": "true" }), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(output("outcome")).toBe("ignored");
    expect(output("reason")).toBe("unknown_environment");
    expect(h.warning).toHaveBeenCalled();
    expect(h.setFailed).not.toHaveBeenCalled();
  });

  it("a network error warns by default, after retries", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    await runDeployment({ getInput: inputsFrom(base), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(h.warning).toHaveBeenCalledWith(expect.stringMatching(/network/));
    expect(h.setFailed).not.toHaveBeenCalled();
  });

  it("a network error fails the step with fail-on-error: true", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    await runDeployment({ getInput: inputsFrom({ ...base, "fail-on-error": "true" }), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(h.setFailed).toHaveBeenCalledWith(expect.stringMatching(/network/));
  });

  it("retries a 5xx and succeeds", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse(503, "busy")).mockResolvedValueOnce(jsonResponse(200, recorded));
    await runDeployment({ getInput: inputsFrom(base), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(output("outcome")).toBe("recorded");
  });

  it("does not retry a 401; warns by default and fails with fail-on-error", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(401, { error: "INTEG_TOKEN_INVALID" }));
    await runDeployment({ getInput: inputsFrom(base), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(h.warning).toHaveBeenCalledWith(expect.stringMatching(/auth/));
    expect(h.setFailed).not.toHaveBeenCalled();

    await runDeployment({ getInput: inputsFrom({ ...base, "fail-on-error": "true" }), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(h.setFailed).toHaveBeenCalledWith(expect.stringMatching(/auth/));
  });

  it("a 400 is malformed and is not retried", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(400, { error: "INTEG_INGEST_MALFORMED" }));
    await runDeployment({ getInput: inputsFrom({ ...base, "fail-on-error": "true" }), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(h.setFailed).toHaveBeenCalledWith(expect.stringMatching(/malformed/));
  });

  it("a misconfiguration is gated like the results action (warning by default)", async () => {
    const fetchImpl = vi.fn();
    await runDeployment({ getInput: inputsFrom({ ...base, component: "" }), env: ghEnv, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(h.warning).toHaveBeenCalledWith(expect.stringMatching(/component/));
    expect(h.setFailed).not.toHaveBeenCalled();
  });
});
