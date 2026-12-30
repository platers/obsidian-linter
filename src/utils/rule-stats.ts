/**
 * How often each rule has run, and how often it changed a file.
 * Only the rule's alias, the two counts, and the date of the last change are
 * kept. The text of a note is never stored, and nothing here leaves the vault.
 */
export type RuleStat = {
  runs: number;
  changes: number;
  lastChanged?: string;
};

export type RuleStats = Record<string, RuleStat>;

export type RuleRunReport = {
  ran: string[];
  changed: string[];
};

/**
 * Adds one lint to the counters.
 * A rule in `ran` counts as a run. A rule also in `changed` counts as a change
 * and gets today as the date it last changed a file.
 */
export function recordRuleRuns(stats: RuleStats, report: RuleRunReport, today: string): RuleStats {
  const next: RuleStats = { ...stats };
  const changed = new Set(report.changed);

  for (const alias of report.ran) {
    const current = next[alias] ?? { runs: 0, changes: 0 };
    next[alias] = {
      runs: current.runs + 1,
      changes: current.changes + (changed.has(alias) ? 1 : 0),
      lastChanged: changed.has(alias) ? today : current.lastChanged,
    };
  }

  return next;
}

/**
 * The counters as plain lines, one rule per line, the rules that change files
 * most often first.
 */
export function formatRuleStats(stats: RuleStats, neverChanged: string): string {
  const rows = Object.entries(stats)
    .filter(([, stat]) => stat.runs > 0)
    .sort((left, right) => right[1].changes - left[1].changes || left[0].localeCompare(right[0]));

  if (rows.length === 0) {
    return '';
  }

  return rows
    .map(([alias, stat]) => `${alias}: ${stat.runs} runs, ${stat.changes} changes, last change ${stat.lastChanged ?? neverChanged}`)
    .join('\n');
}
