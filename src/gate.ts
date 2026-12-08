import * as core from "@actions/core";

/**
 * The fail-on-error gate shared by both entry points: warn by default; fail the step only when
 * fail-on-error is enabled. Honest outcomes (an unknown ci_key, an ignored deployment) never reach
 * this — they are not errors.
 */
export function gate(failOnError: boolean, prefix: string, message: string): void {
  if (failOnError) core.setFailed(`${prefix}: ${message}`);
  else core.warning(`${prefix}: ${message} (not failing the job; set fail-on-error: true to change this)`);
}
