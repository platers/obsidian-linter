import { formatRuleStats, recordRuleRuns, RuleStats } from '../src/utils/rule-stats';

describe('local per-rule lint statistics', () => {
  it('counts a run and a change, and remembers the date of the change', () => {
    const stats = recordRuleRuns({}, { ran: ['trailing-spaces'], changed: ['trailing-spaces'] }, '2026-12-30');

    expect(stats['trailing-spaces']).toEqual({ runs: 1, changes: 1, lastChanged: '2026-12-30' });
  });

  it('counts a run that leaves the file as it was without calling it a change', () => {
    const stats = recordRuleRuns({}, { ran: ['trailing-spaces'], changed: [] }, '2026-12-30');

    expect(stats['trailing-spaces']).toEqual({ runs: 1, changes: 0 });
  });

  it('keeps an earlier change date when a later run changes nothing', () => {
    const first = recordRuleRuns({}, { ran: ['yaml-title'], changed: ['yaml-title'] }, '2026-12-01');
    const second = recordRuleRuns(first, { ran: ['yaml-title'], changed: [] }, '2026-12-30');

    expect(second['yaml-title']).toEqual({ runs: 2, changes: 1, lastChanged: '2026-12-01' });
  });

  it('stores only the rule alias, the counts, and the date', () => {
    const stats = recordRuleRuns({}, { ran: ['heading-blank-lines'], changed: ['heading-blank-lines'] }, '2026-12-30');
    const saved = JSON.stringify(stats);

    expect(saved).not.toContain('#');
    expect(Object.keys(stats['heading-blank-lines']).sort()).toEqual(['changes', 'lastChanged', 'runs']);
  });

  it('lists the rules that change files most often first', () => {
    const stats: RuleStats = {
      'yaml-title': { runs: 4, changes: 1, lastChanged: '2026-12-02' },
      'trailing-spaces': { runs: 4, changes: 3, lastChanged: '2026-12-30' },
    };

    expect(formatRuleStats(stats, 'never')).toEqual([
      'trailing-spaces: 4 runs, 3 changes, last change 2026-12-30',
      'yaml-title: 4 runs, 1 changes, last change 2026-12-02',
    ].join('\n'));
  });

  it('says never when a rule has run without changing a file', () => {
    const stats: RuleStats = { 'yaml-title': { runs: 2, changes: 0 } };

    expect(formatRuleStats(stats, 'never')).toEqual('yaml-title: 2 runs, 0 changes, last change never');
  });

  it('has nothing to show before any rule has run', () => {
    expect(formatRuleStats({}, 'never')).toEqual('');
  });
});
