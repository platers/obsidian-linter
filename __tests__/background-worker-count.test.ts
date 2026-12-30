import { clampBackgroundWorkerCount, DEFAULT_SETTINGS, MAX_BACKGROUND_WORKERS, MIN_BACKGROUND_WORKERS } from '../src/settings-data';

describe('background worker count', () => {
  it('defaults to one worker', () => {
    expect(DEFAULT_SETTINGS.backgroundWorkerCount).toEqual(MIN_BACKGROUND_WORKERS);
    expect(MIN_BACKGROUND_WORKERS).toEqual(1);
    expect(MAX_BACKGROUND_WORKERS).toEqual(3);
  });

  it.each([
    [1, 1],
    [2, 2],
    [3, 3],
    [0, 1],
    [-4, 1],
    [4, 3],
    [9, 3],
    [2.8, 2],
    ['2', 2],
    ['0', 1],
    ['9', 3],
    [undefined, 1],
    [null, 1],
    ['many', 1],
  ])('keeps %p inside 1 to 3 as %p', (value, expected) => {
    expect(clampBackgroundWorkerCount(value)).toEqual(expected);
  });
});
