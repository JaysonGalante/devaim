import { describe, expect, it } from 'vitest';
import { formatFileSize } from './file-size.ts';

describe('formatFileSize', () => {
  it.each([
    { bytes: 205_612_277, english: '206 MB', french: '206\u202fMo' },
    { bytes: 1_500_000_000, english: '1.5 GB', french: '1,5\u202fGo' },
    { bytes: 1500, english: '1.5 kB', french: '1,5\u202fko' },
    { bytes: 1000, english: '1 kB', french: '1\u202fko' },
    { bytes: 999, english: '999 byte', french: '999\u202fo' },
  ])('says $english, or $french, for $bytes bytes', ({ bytes, english, french }) => {
    const sizes = { english: formatFileSize(bytes, 'en'), french: formatFileSize(bytes, 'fr') };

    expect(sizes).toEqual({ english, french });
  });
});
