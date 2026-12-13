import { describe, expect, it } from 'vitest';
import { parseCallScreenshotText } from '../lib/callScreenshot';

// Job date anchor: Sunday, Dec 13, 2026.
const JOB = '2026-12-13';

describe('parseCallScreenshotText', () => {
  it('reads Today with a time', () => {
    expect(parseCallScreenshotText('Incoming call\nToday, 2:34 PM', JOB)).toBe('2026-12-13T14:34');
  });

  it('reads Yesterday anchored to the job date', () => {
    expect(parseCallScreenshotText('Yesterday 11:05 AM', JOB)).toBe('2026-12-12T11:05');
  });

  it('reads a weekday as its most recent occurrence', () => {
    // Dec 13 2026 is a Sunday; Friday was Dec 11.
    expect(parseCallScreenshotText('Friday 9:12 AM', JOB)).toBe('2026-12-11T09:12');
    expect(parseCallScreenshotText('Sunday 8:00 PM', JOB)).toBe('2026-12-13T20:00');
  });

  it('reads month-name dates with and without year', () => {
    expect(parseCallScreenshotText('Dec 12, 2026, 2:34 PM', JOB)).toBe('2026-12-12T14:34');
    expect(parseCallScreenshotText('December 9 at 10:15 AM', JOB)).toBe('2026-12-09T10:15');
  });

  it('reads numeric dates', () => {
    expect(parseCallScreenshotText('12/12/26 2:34 PM', JOB)).toBe('2026-12-12T14:34');
    expect(parseCallScreenshotText('2026-12-12 14:34', JOB)).toBe('2026-12-12T14:34');
  });

  it('handles 12 AM / 12 PM correctly', () => {
    expect(parseCallScreenshotText('Today 12:05 AM', JOB)).toBe('2026-12-13T00:05');
    expect(parseCallScreenshotText('Today 12:05 PM', JOB)).toBe('2026-12-13T12:05');
  });

  it('falls back to the job date for a bare time', () => {
    expect(parseCallScreenshotText('2:34 PM', JOB)).toBe('2026-12-13T14:34');
  });

  it('returns empty when no time is readable', () => {
    expect(parseCallScreenshotText('Incoming call from City of Hollywood', JOB)).toBe('');
    expect(parseCallScreenshotText('', JOB)).toBe('');
  });
});
