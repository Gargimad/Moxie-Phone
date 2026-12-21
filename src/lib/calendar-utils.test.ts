import { describe, expect, it } from 'vitest';
import { calendarDateKey, getCalendarMonthDays, getCalendarWeekDays } from './calendar-utils';

describe('calendar date utilities', () => {
  it('creates a Sunday-to-Saturday grid that contains the complete month', () => {
    const days = getCalendarMonthDays(2026, 1);

    expect(days.length % 7).toBe(0);
    expect(days[0].date.getDay()).toBe(0);
    expect(days[days.length - 1].date.getDay()).toBe(6);
    expect(days.filter(day => day.inCurrentMonth)).toHaveLength(28);
  });

  it('handles leap-year February', () => {
    const days = getCalendarMonthDays(2024, 1);

    expect(days.filter(day => day.inCurrentMonth)).toHaveLength(29);
  });

  it('creates a seven-day week beginning on Sunday', () => {
    const days = getCalendarWeekDays(new Date(2026, 2, 4));

    expect(days).toHaveLength(7);
    expect(days[0].date.getDay()).toBe(0);
    expect(days[3].key).toBe('2026-03-04');
    expect(days[6].date.getDay()).toBe(6);
  });

  it('keeps the date portion of ISO timestamps and rejects invalid dates', () => {
    expect(calendarDateKey('2026-03-08T23:30:00-05:00')).toBe('2026-03-08');
    expect(calendarDateKey('2026-02-30')).toBeNull();
    expect(calendarDateKey('')).toBeNull();
  });
});
