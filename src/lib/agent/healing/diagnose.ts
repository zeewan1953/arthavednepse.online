/**
 * Failure classification and root-cause hints (step 5).
 *
 * The diagnosis never invents data and never proposes an access bypass.
 * Access walls and source downtime are marked "not healable": the only action
 * is to wait, slow down, or ask the administrator.
 */

export type FailureCategory =
  | "source-down"
  | "access-restricted"
  | "layout-change"
  | "selector-broken"
  | "schema-change"
  | "data-missing"
  | "unknown";

export type ProposedAction =
  | { kind: "table-index"; value: number }
  | { kind: "record-path"; value: null }
  | { kind: "mapping"; value: null }
  | { kind: "manual" };

export type Diagnosis = {
  category: FailureCategory;
  healable: boolean;
  reason: string;
  evidence: string;
  suggestions: string[];
  actions: ProposedAction[];
};

export type DiagnoseInput = {
  error: string;
  errorKind?: string;
  source?: { tableIndex?: number; recordPath?: string; mapping?: Record<string, string> };
};

export function diagnoseFailure(input: DiagnoseInput): Diagnosis {
  const error = String(input.error ?? "");
  const kind = String(input.errorKind ?? "");
  const lower = error.toLowerCase();

  if (kind === "blocked" || kind === "robots" || /captcha|login required|access denied|forbidden|robots\.txt/.test(lower)) {
    return {
      category: "access-restricted",
      healable: false,
      reason: "the site refuses automatic access",
      evidence: error,
      suggestions: [
        "Do not bypass the restriction.",
        "Check the site terms and robots.txt, then ask the administrator to confirm access.",
        "If access was allowed before, the site may now require a slower schedule.",
      ],
      actions: [{ kind: "manual" }],
    };
  }

  if (kind === "timeout" || kind === "http" || kind === "launch" || /timed out|econn|enotfound|socket|dns/.test(lower)) {
    return {
      category: "source-down",
      healable: false,
      reason: "the source did not answer",
      evidence: error,
      suggestions: [
        "Wait for the retry with backoff.",
        "Check the site in a browser.",
        "If it stays down, pause the source to stop repeated failures.",
      ],
      actions: [{ kind: "manual" }],
    };
  }

  if (/mapping is uncertain|mapping-required|no fields matched|required fields not found/.test(lower)) {
    return {
      category: "layout-change",
      healable: true,
      reason: "the page fields no longer match the saved mapping",
      evidence: error,
      suggestions: [
        "Review the new column or field names.",
        "Set an explicit mapping for the missing fields.",
        "Test the mapping in the sandbox before approval.",
      ],
      actions: [{ kind: "mapping", value: null }],
    };
  }

  if (/table \d+ is missing|table .* is missing or empty|no table on the page/.test(lower)) {
    const current = input.source?.tableIndex ?? 0;
    const alternatives = [0, 1, 2].filter((i) => i !== current).map((value) => ({ kind: "table-index" as const, value }));
    return {
      category: "selector-broken",
      healable: alternatives.length > 0,
      reason: "the expected table is not on the page",
      evidence: error,
      suggestions: [
        "The page may have moved its table or added a new one above it.",
        "Try the other tables on the page in the sandbox.",
        "If none works, the layout changed too much for an automatic proposal.",
      ],
      actions: alternatives.length ? alternatives : [{ kind: "manual" }],
    };
  }

  if (/recordpath|record path|not an array|no array of records/.test(lower)) {
    return {
      category: "schema-change",
      healable: true,
      reason: "the JSON record path changed",
      evidence: error,
      suggestions: [
        "Let the extractor find the record array again.",
        "Test the new path in the sandbox before approval.",
      ],
      actions: [{ kind: "record-path", value: null }],
    };
  }

  if (/record array is empty|no records|empty/.test(lower)) {
    return {
      category: "data-missing",
      healable: false,
      reason: "the source returned no records",
      evidence: error,
      suggestions: [
        "Do not fill missing values.",
        "Check whether the market was closed or the page is empty today.",
        "Retry later; if it stays empty, ask the administrator.",
      ],
      actions: [{ kind: "manual" }],
    };
  }

  return {
    category: "unknown",
    healable: false,
    reason: "the failure does not match a known pattern",
    evidence: error,
    suggestions: ["Read the audit log and check the source manually."],
    actions: [{ kind: "manual" }],
  };
}
