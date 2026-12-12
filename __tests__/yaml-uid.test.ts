import YamlUid, { isUsableUid, uuidV4, uuidV7, UidFormatValues } from '../src/rules/yaml-uid';
import dedent from 'ts-dedent';
import moment from 'moment';
import { ruleTest } from './common';
import { removeYamlSection } from '../src/utils/yaml';

const fixedUid = (uid: string) => (_format: UidFormatValues, _getTimestampMs: () => number) => uid;
const echoTimestamp = (_format: UidFormatValues, getTimestampMs: () => number) => String(getTimestampMs());
const echoFormat = (format: UidFormatValues, _getTimestampMs: () => number) => format;

ruleTest({
  RuleBuilderClass: YamlUid,
  testCases: [
    {
      testName: 'Adds an id to a note that has none',
      before: dedent`
        ---
        created: 2026-05-21T23:00:00Z
        ---
        # Title
      `,
      after: dedent`
        ---
        created: 2026-05-21T23:00:00Z
        uid: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'Adds frontmatter and an id to a note with no frontmatter at all',
      before: dedent`
        # Title
      `,
      after: dedent`
        ---
        uid: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'An existing UUIDv7 is left alone',
      before: dedent`
        ---
        uid: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        generateUid: fixedUid('00000000-0000-7000-8000-000000000000'),
      },
    },
    {
      testName: 'An existing UUIDv4 is left alone even though the format is UUIDv7',
      before: dedent`
        ---
        uid: aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        format: 'uuid-v7',
        replaceInvalidValues: true,
        generateUid: fixedUid('00000000-0000-7000-8000-000000000000'),
      },
    },
    {
      testName: 'An existing UUIDv8 is left alone',
      before: dedent`
        ---
        uid: aaaaaaaa-bbbb-8ccc-addd-eeeeeeeeeeee
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: aaaaaaaa-bbbb-8ccc-addd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        replaceInvalidValues: true,
        generateUid: fixedUid('00000000-0000-7000-8000-000000000000'),
      },
    },
    {
      testName: 'An empty uid key is filled in',
      before: dedent`
        ---
        uid:
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'An invalid value is left alone by default',
      before: dedent`
        ---
        uid: "{{uuid}}"
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: "{{uuid}}"
        ---
        # Title
      `,
      options: {
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'An invalid value is replaced when the option is on',
      before: dedent`
        ---
        uid: "{{uuid}}"
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        replaceInvalidValues: true,
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'A nested key of the same name does not stand in for the note\'s own id',
      before: dedent`
        ---
        metadata:
          uid:
        uid: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      after: dedent`
        ---
        metadata:
          uid:
        uid: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        generateUid: fixedUid('00000000-0000-7000-8000-000000000000'),
      },
    },
    {
      testName: 'The uid key is configurable',
      before: dedent`
        ---
        created: 2026-05-21T23:00:00Z
        ---
        # Title
      `,
      after: dedent`
        ---
        created: 2026-05-21T23:00:00Z
        note-id: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        uidKey: 'note-id',
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'The created date supplies the timestamp, read from the configured created key',
      before: dedent`
        ---
        created: 2026-05-21T23:00:00Z
        ---
        # Title
      `,
      after: dedent`
        ---
        created: 2026-05-21T23:00:00Z
        uid: 1779404400000
        ---
        # Title
      `,
      options: {
        dateCreatedKey: 'created',
        fileCreatedTime: '2026-09-09T00:00:00Z',
        generateUid: echoTimestamp,
      },
    },
    {
      testName: 'The file system created time is used when the note has no created date',
      before: dedent`
        ---
        title: No created date here
        ---
        # Title
      `,
      after: dedent`
        ---
        title: No created date here
        uid: 1788912000000
        ---
        # Title
      `,
      options: {
        dateCreatedKey: 'created',
        fileCreatedTime: '2026-09-09T00:00:00Z',
        generateUid: echoTimestamp,
      },
    },
    {
      testName: 'An unparseable created date falls back rather than producing a broken id',
      before: dedent`
        ---
        created: not a date
        ---
        # Title
      `,
      after: dedent`
        ---
        created: not a date
        uid: 1788912000000
        ---
        # Title
      `,
      options: {
        dateCreatedKey: 'created',
        fileCreatedTime: '2026-09-09T00:00:00Z',
        generateUid: echoTimestamp,
      },
    },
    {
      testName: 'A regex metacharacter in the uid key cannot clobber an unrelated field',
      before: dedent`
        ---
        idXv2: some-unrelated-field-value
        other: keep-me
        ---
        # Title
      `,
      after: dedent`
        ---
        idXv2: some-unrelated-field-value
        other: keep-me
        id.v2: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        uidKey: 'id.v2',
        replaceInvalidValues: true,
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'A colliding key earlier in the note cannot make a real id look invalid',
      before: dedent`
        ---
        idXv2: some-unrelated-value
        id.v2: aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      after: dedent`
        ---
        idXv2: some-unrelated-value
        id.v2: aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        uidKey: 'id.v2',
        replaceInvalidValues: true,
        generateUid: fixedUid('11111111-1111-7111-8111-111111111111'),
      },
    },
    {
      testName: 'An anchored id is never replaced, so an alias elsewhere is not left dangling',
      before: dedent`
        ---
        uid: &myid aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        other: *myid
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: &myid aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        other: *myid
        ---
        # Title
      `,
      options: {
        replaceInvalidValues: true,
        generateUid: fixedUid('11111111-1111-7111-8111-111111111111'),
      },
    },
    {
      testName: 'A tagged id is never replaced',
      before: dedent`
        ---
        uid: !!str aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: !!str aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        replaceInvalidValues: true,
        generateUid: fixedUid('11111111-1111-7111-8111-111111111111'),
      },
    },
    {
      testName: 'A quoted id is recognised and left alone even with replacement on',
      before: dedent`
        ---
        uid: "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: "aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"
        ---
        # Title
      `,
      options: {
        replaceInvalidValues: true,
        generateUid: fixedUid('11111111-1111-7111-8111-111111111111'),
      },
    },
    {
      testName: 'A single-quoted id is recognised and left alone',
      before: dedent`
        ---
        uid: 'aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee'
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: 'aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee'
        ---
        # Title
      `,
      options: {
        replaceInvalidValues: true,
        generateUid: fixedUid('11111111-1111-7111-8111-111111111111'),
      },
    },
    {
      testName: 'A block scalar id is never replaced, since its body cannot be read here',
      before: dedent`
        ---
        uid: |
          aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: |
          aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        replaceInvalidValues: true,
        generateUid: fixedUid('11111111-1111-7111-8111-111111111111'),
      },
    },
    {
      testName: 'A folded scalar id is never replaced either',
      before: dedent`
        ---
        uid: >
          aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: >
          aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        replaceInvalidValues: true,
        generateUid: fixedUid('11111111-1111-7111-8111-111111111111'),
      },
    },
    {
      testName: 'A created date before 1970 falls back instead of aborting the lint of the file',
      before: dedent`
        ---
        created: 1965-01-01T00:00:00Z
        ---
        # Title
      `,
      after: dedent`
        ---
        created: 1965-01-01T00:00:00Z
        uid: 1788912000000
        ---
        # Title
      `,
      options: {
        dateCreatedKey: 'created',
        fileCreatedTime: '2026-09-09T00:00:00Z',
        generateUid: echoTimestamp,
      },
    },
    {
      testName: 'The configured format reaches the generator',
      before: dedent`
        ---
        created: 2026-05-21T23:00:00Z
        ---
        # Title
      `,
      after: dedent`
        ---
        created: 2026-05-21T23:00:00Z
        uid: uuid-v7
        ---
        # Title
      `,
      options: {
        format: 'uuid-v7',
        generateUid: echoFormat,
      },
    },
    {
      testName: 'A null value is filled in',
      before: dedent`
        ---
        uid: null
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'An empty value under a key with a colon in it is filled in without changing the key',
      before: dedent`
        ---
        title: A note
        dc:identifier:
        ---
        # Title
      `,
      after: dedent`
        ---
        title: A note
        dc:identifier: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee
        ---
        # Title
      `,
      options: {
        uidKey: 'dc:identifier',
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'Frontmatter that does not parse is left alone',
      before: dedent`
        ---
        title: [unclosed
        ---
        # Title
      `,
      after: dedent`
        ---
        title: [unclosed
        ---
        # Title
      `,
      options: {
        generateUid: fixedUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee'),
      },
    },
    {
      testName: 'An id with an inline comment is kept, comment and all',
      before: dedent`
        ---
        uid: aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee # set by hand
        ---
        # Title
      `,
      after: dedent`
        ---
        uid: aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee # set by hand
        ---
        # Title
      `,
      options: {
        replaceInvalidValues: true,
        generateUid: fixedUid('11111111-1111-7111-8111-111111111111'),
      },
    },
    {
      testName: 'The current time is used when there is no created date and no file created time',
      before: dedent`
        ---
        title: A note
        ---
        # Title
      `,
      after: dedent`
        ---
        title: A note
        uid: 1716197400000
        ---
        # Title
      `,
      options: {
        currentTime: moment('2024-05-20T09:30:00Z'),
        generateUid: echoTimestamp,
      },
    },
  ],
});

describe('yaml-uid', () => {
  it('generates a UUIDv7 whose leading bits are the supplied timestamp', () => {
    const timestamp = Date.UTC(2026, 4, 21, 23, 0, 0);
    const uid = uuidV7(timestamp);

    expect(isUsableUid(uid)).toBe(true);
    expect(uid[14]).toBe('7');
    expect(parseInt(uid.slice(0, 8) + uid.slice(9, 13), 16)).toBe(timestamp);
  });

  it('generates a well-formed UUIDv4', () => {
    const uid = uuidV4();

    expect(isUsableUid(uid)).toBe(true);
    expect(uid[14]).toBe('4');
  });

  it('generates a different id on each call', () => {
    const timestamp = Date.UTC(2026, 4, 21, 23, 0, 0);

    expect(uuidV7(timestamp)).not.toBe(uuidV7(timestamp));
    expect(uuidV4()).not.toBe(uuidV4());
  });

  it('treats every UUID version as usable and everything else as not', () => {
    expect(isUsableUid('aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee')).toBe(true);
    expect(isUsableUid('aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee')).toBe(true);
    expect(isUsableUid('aaaaaaaa-bbbb-8ccc-addd-eeeeeeeeeeee')).toBe(true);
    expect(isUsableUid('{{uuid}}')).toBe(false);
    expect(isUsableUid('note-0001')).toBe(false);
    expect(isUsableUid('')).toBe(false);
    expect(isUsableUid(null)).toBe(false);
  });

  it('rejects a timestamp that cannot fit in a UUIDv7', () => {
    expect(() => uuidV7(-1)).toThrow(TypeError);
    expect(() => uuidV7(0x1000000000000)).toThrow(TypeError);
  });

  it('does not throw out of apply for a created date outside the UUIDv7 range', () => {
    const rule = YamlUid.getRule();

    expect(() => rule.apply('---\ncreated: 1965-01-01T00:00:00Z\n---\n# Title\n', {
      dateCreatedKey: 'created',
      uidKey: 'uid',
      format: 'uuid-v7',
      replaceInvalidValues: false,
    })).not.toThrow();
  });

  // every one of these was verified against the real YAML parser to lose the id, or to corrupt the
  // note's other frontmatter, if it were written
  it.each([
    ['null', null],
    ['an empty string', ''],
    ['whitespace only', '   '],
    ['a newline', 'a\nb'],
    ['a key/value colon', 'a: b'],
    ['a comment marker', '#uid'],
    ['a sequence marker', '- id'],
    ['a flow sequence opener', '[uid'],
    ['a flow mapping opener', '{uid'],
    ['a tag marker', '!uid'],
    ['an anchor marker', '&uid'],
    ['a complex key marker', '? tag'],
  ])('writes nothing when the configured key is %s', (_label, badKey) => {
    const rule = YamlUid.getRule();
    const before = '---\nnote-id: aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee\n---\n# Title\n';

    let after: string;
    expect(() => {
      after = rule.apply(before, {
        uidKey: badKey,
        format: 'uuid-v7',
        replaceInvalidValues: false,
      });
    }).not.toThrow();

    // no throw, and no second identity field invented under a key the vault may not use
    expect(after).toBe(before);
  });

  it('does not give a note without frontmatter an empty block when the key is unusable', () => {
    const rule = YamlUid.getRule();
    const before = '# Title\nsome body text';

    // initYAML would add `---\n---\n`, so the key has to be judged before it runs
    expect(rule.apply(before, {
      uidKey: '',
      format: 'uuid-v7',
      replaceInvalidValues: false,
    })).toBe(before);
  });

  // every one of these leaves the note without an id, so every one must be filled in. A quoted
  // empty string was silently skipped before, because this rule and yaml-title had grown two
  // copies of "is it empty" and the copies disagreed.
  it.each([
    ['no value at all', '---\nuid:\n---\n# T\n'],
    ['whitespace only', '---\nuid:   \n---\n# T\n'],
    ['a double-quoted empty string', '---\nuid: ""\n---\n# T\n'],
    ['a single-quoted empty string', '---\nuid: \'\'\n---\n# T\n'],
    ['a quoted run of spaces', '---\nuid: "   "\n---\n# T\n'],
  ])('fills in an id when the existing value is %s', (_label, before) => {
    const rule = YamlUid.getRule();
    const after = rule.apply(before, {
      uidKey: 'uid',
      format: 'uuid-v7',
      replaceInvalidValues: false,
      dateCreatedKey: 'created',
    });

    const written = /\nuid: (\S+)\n/.exec(after);
    expect(isUsableUid(written?.[1] ?? null)).toBe(true);
  });

  it.each([
    ['the default', 'uid'],
    ['a hyphenated key', 'note-id'],
    ['a dotted key', 'meta.id'],
    ['a colon-namespaced key', 'dc:identifier'],
    ['a key with a space', 'note id'],
    ['a unicode key', 'üid'],
  ])('still writes an id for %s', (_label, goodKey) => {
    const rule = YamlUid.getRule();
    const after = rule.apply('---\ntitle: no id\n---\n# Title\n', {
      uidKey: goodKey,
      format: 'uuid-v7',
      replaceInvalidValues: false,
    });

    expect(after).toContain(`${goodKey}: `);
    // and what was written parses back to exactly that key holding a usable id
    const written = /\n([^\n]+): ([^\n]+)\n---/.exec(after);
    expect(written?.[1]).toBe(goodKey);
    expect(isUsableUid(written?.[2] ?? null)).toBe(true);
  });

  it.each([
    ['the default', 'uid'],
    ['a hyphenated key', 'note-id'],
    ['a dotted key', 'meta.id'],
    ['a colon-namespaced key', 'dc:identifier'],
    ['a key with a space', 'note id'],
    ['a unicode key', 'üid'],
  ])('keeps an existing id under %s even when replacing unusable values', (_label, goodKey) => {
    const rule = YamlUid.getRule();
    const before = `---\n${goodKey}: aaaaaaaa-bbbb-7ccc-8ddd-eeeeeeeeeeee\n---\n# Title\n`;
    const after = rule.apply(before, {
      uidKey: goodKey,
      format: 'uuid-v7',
      replaceInvalidValues: true,
    });

    expect(after).toBe(before);
  });

  it('treats a quoted id the same as a plain one, since the parser removes the quotes', () => {
    const rule = YamlUid.getRule();
    for (const value of ['"aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee"', '\'aaaaaaaa-bbbb-4ccc-9ddd-eeeeeeeeeeee\'']) {
      const before = `---\nuid: ${value}\n---\n# Title\n`;
      expect(rule.apply(before, { uidKey: 'uid', replaceInvalidValues: true })).toBe(before);
    }
  });

  it('makes a UUIDv4 by default', () => {
    const rule = YamlUid.getRule();
    const after = rule.apply('---\ntitle: A note\n---\n# Title\n', {});
    const written = /\nuid: (\S+)\n/.exec(after);

    expect(isUsableUid(written?.[1] ?? null)).toBe(true);
    expect(written?.[1][14]).toBe('4');
  });

  it('gives the same output when run twice', () => {
    const rule = YamlUid.getRule();
    const once = rule.apply('# Title\n', {});

    expect(rule.apply(once, {})).toBe(once);
  });
});

// the rule writes under keys such as dc:identifier, so the section helpers must find the whole key
describe('a colon inside the UID key', () => {
  it('removes the whole section of a colon-namespaced key', () => {
    expect(removeYamlSection('title: x\ndc:identifier: old\n', 'dc:identifier')).toBe('title: x\n');
  });
});
