import { firstCommaSegment, headerFirst } from '../../utils/http-headers';

describe('headerFirst', () => {
  it('returns undefined when value is undefined', () => {
    expect(headerFirst(undefined)).toBeUndefined();
  });

  it('returns plain string unchanged', () => {
    expect(headerFirst('Bearer tok')).toBe('Bearer tok');
    expect(headerFirst('')).toBe('');
  });

  it('returns first element of a non-empty array', () => {
    expect(headerFirst(['first', 'second'])).toBe('first');
  });

  it('returns undefined for an empty array', () => {
    expect(headerFirst([])).toBeUndefined();
  });

  it('returns undefined when first array slot is nullish', () => {
    expect(headerFirst([undefined as unknown as string])).toBeUndefined();
    expect(headerFirst([null as unknown as string])).toBeUndefined();
  });
});

describe('firstCommaSegment', () => {
  it('returns undefined when value is undefined', () => {
    expect(firstCommaSegment(undefined)).toBeUndefined();
  });

  it('returns single token unchanged', () => {
    expect(firstCommaSegment('abc')).toBe('abc');
    expect(firstCommaSegment('  id-1  ')).toBe('id-1');
  });

  it('returns first comma-separated segment trimmed', () => {
    expect(firstCommaSegment('a, b')).toBe('a');
    expect(firstCommaSegment('dup-client-first, dup-client-second')).toBe('dup-client-first');
  });

  it('returns undefined for empty or whitespace-only first segment', () => {
    expect(firstCommaSegment('')).toBeUndefined();
    expect(firstCommaSegment('  ')).toBeUndefined();
    expect(firstCommaSegment(' , second')).toBeUndefined();
  });
});
