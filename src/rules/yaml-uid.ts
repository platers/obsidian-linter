import { moment } from 'obsidian';
import { Options, RuleType } from '../rules';
import RuleBuilder, { BooleanOptionBuilder, DropdownOptionBuilder, ExampleBuilder, OptionBuilderBase, TextOptionBuilder } from './rule-builder';
import dedent from 'ts-dedent';
import { isMap, isScalar, parseDocument } from 'yaml';
import { getYamlSectionValue, initYAML, loadYAML, setYamlSection } from '../utils/yaml';
import { yamlRegex } from '../utils/regex';

export type UidFormatValues = 'uuid-v4' | 'uuid-v7';

/**
 * A well-formed UUID of any version, with the RFC 9562 variant bits. Any version counts, so that
 * changing the format setting never makes the ids a vault already has look wrong.
 */
const USABLE_UID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * The value this rule writes when it probes a key. Any valid UUID would do.
 */
const KEY_PROBE_VALUE = '00000000-0000-4000-8000-000000000000';

/**
 * Tells if a parsed frontmatter value is a UUID that this rule keeps.
 * @param {unknown} value - The value as the YAML parser returns it
 * @return {boolean} Whether the value is a well-formed UUID of any version
 */
export function isUsableUid(value: unknown): boolean {
  return typeof value === 'string' && USABLE_UID.test(value.trim());
}

/**
 * Tells if a parsed frontmatter value holds nothing: no value, `null`, or a string with no text.
 * @param {unknown} value - The value as the YAML parser returns it
 * @return {boolean} Whether the key has no value
 */
function isEmptyValue(value: unknown): boolean {
  return value == null || (typeof value === 'string' && value.trim() === '');
}

/**
 * Tells if the source text of a value is a YAML construct whose meaning is more than its own line:
 * a block or folded scalar (`|`, `>`), an anchor (`&`), an alias (`*`) or a tag (`!`). An anchored
 * value can be used by an alias somewhere else, so replacing it could break the frontmatter.
 * @param {string} rawValue - The source text of the value after the key's colon
 * @return {boolean} Whether the value must never be replaced
 */
function isYamlConstruct(rawValue: string): boolean {
  return /^[|>&*!]/.test(rawValue.trim());
}

/**
 * Tells if `<key>: <value>` gives exactly one string key that holds exactly that value. The YAML parser
 * decides, not a list of characters: `dc:identifier` is a valid key, while a key that starts with
 * `#`, `- `, `[`, `{`, `!`, `&` or `? ` would make the line a comment, a list item, a flow
 * collection, a tag, an anchor or a complex key.
 * @param {string} key - The configured key, already trimmed
 * @return {boolean} Whether the key can be written and read back unchanged
 */
function isWritableFrontmatterKey(key: string): boolean {
  if (key === '') {
    return false;
  }

  // logLevel 'error' keeps the parser from printing a warning for a key such as `{uid` on every lint
  const document = parseDocument(`${key}: ${KEY_PROBE_VALUE}\n`, { logLevel: 'error' });
  if (document.errors.length > 0 || !isMap(document.contents) || document.contents.items.length !== 1) {
    return false;
  }

  // the key must be the string itself: a key such as `123` or `true` parses as a number or a
  // boolean, which the section helpers do not match, so the id would be written a second time
  const pair = document.contents.items[0];
  return isScalar(pair.key) && pair.key.value === key &&
    isScalar(pair.value) && pair.value.value === KEY_PROBE_VALUE;
}

function bytesToUuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function randomBytes(): Uint8Array {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytes;
}

/**
 * A UUIDv7 holds its timestamp in 48 bits, so only times from 1970 to about the year 10889 fit.
 * @param {number} timestampMs - Milliseconds since the epoch
 * @return {boolean} Whether the time fits in a UUIDv7
 */
export function fitsInUuidV7(timestampMs: number): boolean {
  const timestamp = Math.trunc(timestampMs);
  return Number.isFinite(timestamp) && timestamp >= 0 && timestamp <= 0xffffffffffff;
}

/**
 * Writes a 48-bit big-endian millisecond timestamp into the first six bytes and sets the version
 * and variant bits. The other bytes stay as given.
 * @param {Uint8Array} bytes - The sixteen bytes of the id
 * @param {number} timestampMs - Milliseconds since the epoch
 * @return {string} A UUIDv7
 */
function layOutUuidV7(bytes: Uint8Array, timestampMs: number): string {
  const timestamp = Math.trunc(timestampMs);
  if (!fitsInUuidV7(timestamp)) {
    throw new TypeError(`Invalid UUIDv7 timestamp: ${timestampMs}`);
  }

  const high = Math.floor(timestamp / 0x100000000);
  const low = timestamp >>> 0;

  bytes[0] = (high >>> 8) & 0xff;
  bytes[1] = high & 0xff;
  bytes[2] = (low >>> 24) & 0xff;
  bytes[3] = (low >>> 16) & 0xff;
  bytes[4] = (low >>> 8) & 0xff;
  bytes[5] = low & 0xff;
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  return bytesToUuid(bytes);
}

export function uuidV7(timestampMs: number): string {
  return layOutUuidV7(randomBytes(), timestampMs);
}

export function uuidV4(): string {
  const bytes = randomBytes();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytesToUuid(bytes);
}

/**
 * Used only by the examples, which must give the same output on every docs build.
 * @param {number} timestampMs - Milliseconds since the epoch
 * @return {string} A UUIDv7 whose random bits are all zero
 */
function uuidV7WithoutRandomBits(timestampMs: number): string {
  return layOutUuidV7(new Uint8Array(16), timestampMs);
}

function defaultGenerateUid(format: UidFormatValues, getTimestampMs: () => number): string {
  return format === 'uuid-v7' ? uuidV7(getTimestampMs()) : uuidV4();
}

class YamlUidOptions implements Options {
  @RuleBuilder.noSettingControl()
  fileCreatedTime?: string;

  /**
   * The file's created time in milliseconds since the epoch. It is used before fileCreatedTime,
   * since the formatted value uses the locale's digits and may not parse as ISO 8601.
   */
  @RuleBuilder.noSettingControl()
  fileCreatedTimestamp?: number;

  @RuleBuilder.noSettingControl()
  currentTime?: moment.Moment;

  /**
   * Lets tests and examples give a fixed id. Left undefined in normal use.
   */
  @RuleBuilder.noSettingControl()
  generateUid?: (format: UidFormatValues, getTimestampMs: () => number) => string;

  uidKey?: string = 'uid';

  format?: UidFormatValues = 'uuid-v4';

  replaceInvalidValues?: boolean = false;
}

@RuleBuilder.register
export default class YamlUid extends RuleBuilder<YamlUidOptions> {
  constructor() {
    super({
      nameKey: 'rules.yaml-uid.name',
      descriptionKey: 'rules.yaml-uid.description',
      type: RuleType.YAML,
    });
  }
  get OptionsClass(): new () => YamlUidOptions {
    return YamlUidOptions;
  }
  apply(text: string, options: YamlUidOptions): string {
    // checked before initYAML so that a note with no frontmatter does not get an empty block when
    // nothing will be written: without a usable key there is no way to know which key holds the id
    const uidKey = typeof options.uidKey === 'string' ? options.uidKey.trim() : '';
    if (!isWritableFrontmatterKey(uidKey)) {
      return text;
    }

    const originalText = text;
    text = initYAML(text);

    const yamlMatch = text.match(yamlRegex);
    if (!yamlMatch) {
      return originalText;
    }

    const yaml = yamlMatch[1];
    let frontmatter: Record<string, unknown>;
    try {
      frontmatter = loadYAML(yaml);
    } catch {
      // the id cannot be judged in frontmatter that does not parse, so it is left alone
      return originalText;
    }

    if (frontmatter == null || typeof frontmatter !== 'object' || Array.isArray(frontmatter)) {
      return originalText;
    }

    if (Object.prototype.hasOwnProperty.call(frontmatter, uidKey)) {
      const existingValue = frontmatter[uidKey];
      if (isUsableUid(existingValue)) {
        return originalText;
      }

      if (!isEmptyValue(existingValue)) {
        if (!options.replaceInvalidValues) {
          return originalText;
        }

        const rawValue = getYamlSectionValue(yaml, uidKey, false);
        if (rawValue == null || isYamlConstruct(rawValue)) {
          return originalText;
        }
      }
    }

    const generate = options.generateUid ?? defaultGenerateUid;
    const uid = generate(options.format, () => this.getCreatedTimestamp(options));
    const newYaml = setYamlSection(yaml, uidKey, ` ${uid}`, false);

    // the section helpers work on block mappings; frontmatter in another style, such as a flow
    // mapping, can come out broken, so the result must parse and hold the new id at the key
    let written: Record<string, unknown>;
    try {
      written = loadYAML(newYaml);
    } catch {
      return originalText;
    }

    if (written == null || typeof written !== 'object' || Array.isArray(written) || written[uidKey] !== uid) {
      return originalText;
    }

    return text.replace(yamlMatch[0], () => `---\n${newYaml}---`);
  }
  /**
   * Gets the time to put in a UUIDv7: the file's created time, then the current time.
   * @param {YamlUidOptions} options - The rule's options
   * @return {number} Milliseconds since the epoch
   */
  getCreatedTimestamp(options: YamlUidOptions): number {
    const candidates: number[] = [];
    if (typeof options.fileCreatedTimestamp === 'number') {
      candidates.push(options.fileCreatedTimestamp);
    }

    if (typeof options.fileCreatedTime === 'string' && options.fileCreatedTime.trim() !== '') {
      candidates.push(moment(options.fileCreatedTime.trim(), moment.ISO_8601, true).valueOf());
    }

    for (const candidate of candidates) {
      // a time before 1970 does not fit in a UUIDv7, so it falls through to the next one
      if (fitsInUuidV7(candidate)) {
        return candidate;
      }
    }

    const now = (options.currentTime ?? moment()).valueOf();
    return fitsInUuidV7(now) ? now : 0;
  }
  get exampleBuilders(): ExampleBuilder<YamlUidOptions>[] {
    return [
      new ExampleBuilder({
        description: 'Adds a UUIDv4 to a note that has no id. Note: the id in this example is fixed; the rule makes a random one.',
        before: dedent`
          ---
          title: My New Note
          ---
          # My New Note
        `,
        after: dedent`
          ---
          title: My New Note
          uid: 550e8400-e29b-41d4-a716-446655440000
          ---
          # My New Note
        `,
        options: {
          generateUid: () => '550e8400-e29b-41d4-a716-446655440000',
        },
      }),
      new ExampleBuilder({
        description: 'Adds frontmatter with an id to a note that has no frontmatter. Note: the id in this example is fixed; the rule makes a random one.',
        before: dedent`
          # My New Note
        `,
        after: dedent`
          ---
          uid: 550e8400-e29b-41d4-a716-446655440000
          ---
          # My New Note
        `,
        options: {
          generateUid: () => '550e8400-e29b-41d4-a716-446655440000',
        },
      }),
      new ExampleBuilder({
        description: 'When `format = \'UUIDv7\'`, the id starts with the time the file was created. Note: the file in this example was created at 2024-05-20T09:30:00Z, and the random part of the id is all zeros.',
        before: dedent`
          ---
          title: My New Note
          ---
          # My New Note
        `,
        after: dedent`
          ---
          title: My New Note
          uid: 018f9556-1dc0-7000-8000-000000000000
          ---
          # My New Note
        `,
        options: {
          format: 'uuid-v7',
          fileCreatedTime: '2024-05-20T09:30:00Z',
          generateUid: (_format: UidFormatValues, getTimestampMs: () => number) => uuidV7WithoutRandomBits(getTimestampMs()),
        },
      }),
      new ExampleBuilder({
        description: 'An id that is already there is never changed, whatever its UUID version',
        before: dedent`
          ---
          uid: 018f9556-1dc0-7a2b-9c3d-4e5f60718293
          ---
          # My New Note
        `,
        after: dedent`
          ---
          uid: 018f9556-1dc0-7a2b-9c3d-4e5f60718293
          ---
          # My New Note
        `,
      }),
      new ExampleBuilder({
        description: 'When `replace invalid values = true`, a value that is not a UUID is replaced. Note: the id in this example is fixed; the rule makes a random one.',
        before: dedent`
          ---
          uid: <% tp.user.uuid() %>
          ---
          # My New Note
        `,
        after: dedent`
          ---
          uid: 550e8400-e29b-41d4-a716-446655440000
          ---
          # My New Note
        `,
        options: {
          replaceInvalidValues: true,
          generateUid: () => '550e8400-e29b-41d4-a716-446655440000',
        },
      }),
    ];
  }
  get optionBuilders(): OptionBuilderBase<YamlUidOptions>[] {
    return [
      new TextOptionBuilder({
        OptionsClass: YamlUidOptions,
        nameKey: 'rules.yaml-uid.uid-key.name',
        descriptionKey: 'rules.yaml-uid.uid-key.description',
        optionsKey: 'uidKey',
      }),
      new DropdownOptionBuilder<YamlUidOptions, UidFormatValues>({
        OptionsClass: YamlUidOptions,
        nameKey: 'rules.yaml-uid.format.name',
        descriptionKey: 'rules.yaml-uid.format.description',
        optionsKey: 'format',
        records: [
          {
            value: 'uuid-v4',
            description: 'A random UUIDv4',
          },
          {
            value: 'uuid-v7',
            description: 'A UUIDv7, which starts with the time the file was created, so that ids sort by age',
          },
        ],
      }),
      new BooleanOptionBuilder({
        OptionsClass: YamlUidOptions,
        nameKey: 'rules.yaml-uid.replace-invalid-values.name',
        descriptionKey: 'rules.yaml-uid.replace-invalid-values.description',
        optionsKey: 'replaceInvalidValues',
      }),
    ];
  }
}
