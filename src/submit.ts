import type { OperationalError } from "./errors.js";
import { requestWithRetry, type FetchFn } from "./transport.js";

/** One ignored result in the honest disposition. */
export interface IgnoredResult {
  ciKey: string;
  reason: string;
}

/** The ingest endpoint's honest disposition (response shape — owned by the server). */
export interface Disposition {
  /** Null when the batch was reported without a commit (commit is optional attribution). */
  commit: string | null;
  /** Null when no component was given. Older servers omit the field entirely. */
  component?: string | null;
  environment: string;
  accepted: number;
  ignored: IgnoredResult[];
  appliedToLibrary: number;
  appliedToOpenRuns: number;
}

export type SubmitResult = { ok: true; disposition: Disposition; file: string } | { ok: false; error: OperationalError };

export interface SubmitArgs {
  apiUrl: string;
  /** Optional attribution; the query parameter is omitted when absent. */
  commit: string | undefined;
  /** Optional attribution; the query parameter is omitted when absent. */
  component: string | undefined;
  environment: string;
  token: string;
  idempotencyKey: string;
  fileBytes: Uint8Array;
  file: string;
}

/** Build the JUnit-upload URL. Absent optional values are omitted, never sent empty. */
export function buildResultsUrl(args: Pick<SubmitArgs, "apiUrl" | "commit" | "component" | "environment">): string {
  const params = new URLSearchParams({ environment: args.environment });
  if (args.commit) params.set("commit", args.commit);
  if (args.component) params.set("component", args.component);
  return `${args.apiUrl}/api/ci/results?${params.toString()}`;
}

/**
 * POST one JUnit file (raw XML body) to the ingest endpoint. Reuses the server-side JUnit parse +
 * `[nhf:ci_key]` extraction — no client-side parsing. Retry and error classification live in the
 * shared transport. Never throws — returns a discriminated result.
 */
export async function submitFile(args: SubmitArgs, fetchImpl: FetchFn = fetch): Promise<SubmitResult> {
  const res = await requestWithRetry<Disposition>(
    {
      url: buildResultsUrl(args),
      method: "POST",
      token: args.token,
      headers: { "content-type": "application/xml", "idempotency-key": args.idempotencyKey },
      body: args.fileBytes,
      label: args.file,
      file: args.file,
    },
    fetchImpl,
  );
  return res.ok ? { ok: true, disposition: res.data, file: args.file } : { ok: false, error: res.error };
}
