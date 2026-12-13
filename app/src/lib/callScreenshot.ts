/**
 * Dan, Dec 13: reading the call date/time out of a call screenshot.
 *
 * The OCR step (tesseract.js, lazy-loaded in the form) turns the picture
 * into text; this module turns that text into a `datetime-local` value.
 * Phone call logs / incoming-call screens typically show one of:
 *   "Today, 2:34 PM" · "Yesterday 11:05 AM" · "Friday 9:12 AM"
 *   "Dec 12, 2026, 2:34 PM" · "12/12/26 2:34 PM" · "2:34 PM" alone
 * Relative dates (Today / Yesterday / weekday) anchor to the job date,
 * per Dan's spec. Returns '' when no time can be read.
 */

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
  may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10,
  dec: 11, december: 11,
};

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalValue(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Parse a "YYYY-MM-DD" job date into a local Date at midnight; today if invalid. */
function anchorDate(jobDate: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((jobDate || '').trim());
  if (m) {
    const d = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    if (!Number.isNaN(d.getTime())) return d;
  }
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate());
}

interface TimeHit {
  hours: number;
  minutes: number;
  index: number;
}

/** First plausible clock time in the text ("2:34 PM", "14:34", "2.34 pm"). */
function findTime(text: string): TimeHit | null {
  const re = /\b(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    let hours = parseInt(m[1], 10);
    const minutes = parseInt(m[2], 10);
    const suffix = (m[3] || '').replace(/\./g, '').toLowerCase();
    if (minutes > 59) continue;
    if (suffix === 'pm' && hours < 12) hours += 12;
    if (suffix === 'am' && hours === 12) hours = 0;
    if (hours > 23) continue;
    // A bare "12:34" with no am/pm could be a duration or a date fragment;
    // still accept it — call screens show the call time prominently.
    return { hours, minutes, index: m.index };
  }
  return null;
}

/**
 * Extract the call date/time from OCR text of a call screenshot.
 * `jobDate` is the job's "YYYY-MM-DD" date — Today/Yesterday/weekday
 * mentions resolve against it. Returns a `datetime-local` value
 * ("YYYY-MM-DDTHH:mm") or '' when nothing readable was found.
 */
export function parseCallScreenshotText(text: string, jobDate: string): string {
  if (!text || !text.trim()) return '';
  const lower = text.toLowerCase();
  const time = findTime(text);
  if (!time) return '';
  const anchor = anchorDate(jobDate);

  const withTime = (d: Date): string => {
    const out = new Date(d.getFullYear(), d.getMonth(), d.getDate(), time.hours, time.minutes);
    return toLocalValue(out);
  };

  // Explicit numeric date: 12/12/2026, 12-12-26, 2026-12-12
  const numeric =
    /\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/.exec(text) ??
    (() => {
      const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(text);
      return iso ? [iso[0], iso[2], iso[3], iso[1]] as unknown as RegExpExecArray : null;
    })();
  if (numeric) {
    const month = parseInt(numeric[1], 10) - 1;
    const day = parseInt(numeric[2], 10);
    let year = parseInt(numeric[3], 10);
    if (year < 100) year += 2000;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return withTime(new Date(year, month, day));
    }
  }

  // Month-name date: Dec 12, December 12 2026, 12 Dec 2026
  const monthFirst = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/i.exec(text);
  const dayFirst = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:,?\s+(\d{4}))?/i.exec(text);
  const named = monthFirst
    ? { month: MONTHS[monthFirst[1].toLowerCase()], day: parseInt(monthFirst[2], 10), year: monthFirst[3] ? parseInt(monthFirst[3], 10) : anchor.getFullYear() }
    : dayFirst
      ? { month: MONTHS[dayFirst[2].toLowerCase()], day: parseInt(dayFirst[1], 10), year: dayFirst[3] ? parseInt(dayFirst[3], 10) : anchor.getFullYear() }
      : null;
  if (named && named.month !== undefined && named.day >= 1 && named.day <= 31) {
    const d = new Date(named.year, named.month, named.day);
    // A month/day with no year that lands far in the future of the job
    // date is almost certainly last year (e.g. Dec call, Jan job).
    if (!monthFirst?.[3] && !dayFirst?.[3] && d.getTime() - anchor.getTime() > 183 * 86400000) {
      d.setFullYear(d.getFullYear() - 1);
    }
    return withTime(d);
  }

  // Relative dates, anchored to the job date.
  if (/\byesterday\b/.test(lower)) {
    const d = new Date(anchor);
    d.setDate(d.getDate() - 1);
    return withTime(d);
  }
  if (/\btoday\b/.test(lower)) return withTime(anchor);
  for (let i = 0; i < WEEKDAYS.length; i++) {
    if (new RegExp(`\\b${WEEKDAYS[i]}\\b`).test(lower)) {
      // Most recent occurrence of that weekday on or before the job date.
      const d = new Date(anchor);
      const diff = (d.getDay() - i + 7) % 7;
      d.setDate(d.getDate() - diff);
      return withTime(d);
    }
  }

  // Time only: assume the job date itself.
  return withTime(anchor);
}
