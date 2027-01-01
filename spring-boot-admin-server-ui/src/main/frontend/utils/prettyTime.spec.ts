import { describe, expect, it, vi } from 'vitest';

import en from '../i18n/i18n.en.json';
import { usePrettyTime } from './prettyTime';

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    locale: { value: 'en' },
    t: (key: string, { count }: { count?: number } = {}) => {
      const message = key
        .split('.')
        .reduce((acc: any, part) => acc?.[part], en as any);
      return String(message).replace('{count}', String(count));
    },
  }),
}));

const DAY = 24 * 60 * 60 * 1000;

describe('formatTime', () => {
  const { formatTime } = usePrettyTime();

  it('formats a duration below one week in days and smaller units', () => {
    expect(formatTime(3 * DAY + 2 * 60 * 60 * 1000)).toBe('3d 2h ');
  });

  it('does not repeat the same duration in several units for 7 days', () => {
    expect(formatTime(7 * DAY)).toBe('1wk ');
  });

  it('shows the remaining days next to the weeks', () => {
    expect(formatTime(8 * DAY)).toBe('1wk 1d ');
  });

  it('shows 31 days as one month only', () => {
    expect(formatTime(31 * DAY)).toBe('1mo ');
  });
});
