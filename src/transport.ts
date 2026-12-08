import { setTimeout as sleep } from "node:timers/promises";

import { BASE_BACKOFF_MS, MAX_ATTEMPTS } from "./constants.js";
import { isRetriable, kindForStatus, type OperationalError } from "./errors.js";

/**
 * Shared HTTP transport for both entry points (results + deployment). One request with bounded retry
 * for transient failures (network / 5xx / 429), honoring Retry-After. Never throws — returns a
 * discriminated result so callers route every failure through the fail-on-error gate.
 */

export type FetchFn = typeof fetch;

export type TransportResult<T> = { ok: true; data: T } | { ok: false; error: OperationalError };

export interface RequestArgs {
  url: string;
  method: "GET" | "POST";
  token: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  /** What the request is about, used in error messages (e.g. the JUnit file, or "deployment report"). */
  label: string;
  /** Attached to the operational error when the request relates to a file. */
  file?: string;
}

export async function requestWithRetry<T>(args: RequestArgs, fetchImpl: FetchFn = fetch): Promise<TransportResult<T>> {
  const withFile = (e: OperationalError): OperationalError => (args.file === undefined ? e : { ...e, file: args.file });
  let lastError: OperationalError = withFile({ kind: "network", message: "request was not attempted" });

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      const init: RequestInit = {
        method: args.method,
        headers: { authorization: `Bearer ${args.token}`, ...args.headers },
      };
      if (args.body !== undefined) init.body = args.body;
      res = await fetchImpl(args.url, init);
    } catch (err) {
      lastError = withFile({ kind: "network", message: `network error contacting NoHotfix: ${errMessage(err)}` });
      if (attempt < MAX_ATTEMPTS) await backoff(attempt, null);
      continue;
    }

    if (res.ok) {
      try {
        return { ok: true, data: (await res.json()) as T };
      } catch (err) {
        // A 2xx with an unreadable body is a contract surprise — treat as malformed (not retriable).
        return { ok: false, error: withFile({ kind: "malformed", message: `could not parse the NoHotfix response: ${errMessage(err)}` }) };
      }
    }

    const kind = kindForStatus(res.status);
    lastError = withFile({ kind, message: `NoHotfix returned ${res.status} ${res.statusText || ""}`.trim() + ` for ${args.label}` });
    if (attempt < MAX_ATTEMPTS && isRetriable(kind)) {
      await backoff(attempt, res.headers.get("retry-after"));
      continue;
    }
    return { ok: false, error: lastError };
  }

  return { ok: false, error: lastError };
}

async function backoff(attempt: number, retryAfter: string | null): Promise<void> {
  const headerMs = retryAfter ? Number(retryAfter) * 1000 : NaN;
  const delay = Number.isFinite(headerMs) && headerMs > 0 ? headerMs : BASE_BACKOFF_MS * 2 ** (attempt - 1);
  await sleep(delay);
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
