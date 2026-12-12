import {getYamlSectionValue, setYamlSection} from '../src/utils/yaml';

describe('a colon inside a YAML key', () => {
  it.each([
    ['a colon-namespaced key', 'dc:identifier: abc\n', 'dc:identifier', 'abc'],
    ['a key whose value holds a colon', 'url: http://example.com\n', 'url', 'http://example.com'],
    ['a key with no value', 'dc:identifier:\n', 'dc:identifier', ''],
    ['a double-quoted key holding a colon', '"a: b": c\n', 'a: b', 'c'],
    ['a single-quoted key holding a colon', '\'a: b\': c\n', 'a: b', 'c'],
    ['a double-quoted key in a flow mapping with no space after the colon', '{"a":b}\n', 'a', 'b'],
    ['a single-quoted key in a flow mapping with no space after the colon', '{\'a\':b}\n', 'a', 'b'],
  ])('reads the value of %s', (_label, yaml, key, expected) => {
    expect(getYamlSectionValue(yaml, key, false)).toBe(expected);
  });

  it('does not read the value of the shorter key a colon in a longer key starts', () => {
    expect(getYamlSectionValue('dc:identifier: abc\n', 'dc', false)).toBeNull();
  });

  it.each([
    ['a double-quoted key', '{"a":b}\n'],
    ['a single-quoted key', '{\'a\':b}\n'],
  ])('replaces the value of %s in a flow mapping with no space after the colon', (_label, yaml) => {
    expect(getYamlSectionValue(setYamlSection(yaml, 'a', 'c'), 'a', false)).toBe('c');
  });

  it('replaces only the value of a colon-namespaced key', () => {
    expect(setYamlSection('title: x\ndc:identifier: old\n', 'dc:identifier', ' new')).toBe('title: x\ndc:identifier: new\n');
  });
});
