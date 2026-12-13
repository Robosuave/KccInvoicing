/**
 * Board-Up job template (Aquick Board-up company): field definitions,
 * material-estimate math, and the plain-text job summary used by
 * Email-this-job / Text-this-job.
 *
 * Estimates only — there are intentionally NO dollar prices, rates, or cost
 * totals. Formula shown verbatim in the UI:
 * "Estimate uses 12 sq ft/window, 21/door, 32/slider, 64/garage + 15% waste.
 *  Planning only — measure on site."
 */

export interface BoardUpDetails {
  cityName: string;
  otherCustomerName: string;
  /** Who called the job in (Dan's crew-entry "Caller name"). */
  callerName: string;
  /**
   * Dan, Nov 7: picture of the incoming call, saved with the job for
   * information only. Deliberately NOT part of `photos` — it never enters
   * the job photos, the Pictures PDF, or any other PDF. Storage path in
   * the invoice-attachments bucket, '' when none.
   */
  callPhoto: string;
  /**
   * Dan, Nov 7: date and time of the incoming call, typed in by hand, so
   * the real call time is recorded even when the picture is added later.
   * `datetime-local` value ("YYYY-MM-DDTHH:mm"), '' when unset.
   */
  callTime: string;
  streetAddress: string;
  city: string;
  /** State for the property address (Dan's crew-entry "State", prefilled Florida). */
  state: string;
  /** Job time of day (Dan's crew-entry "Time"); the job date itself is the
   * invoice/job date shown in the editor above this form. */
  jobTime: string;
  phone: string;
  caseNumber: string;
  requestingOfficer: string;
  propertyType: string;
  serviceNeeded: string;
  urgency: string;
  neededBy: string;
  /** Reference link, prefilled with the Aquick login URL (editable per job). */
  referenceLink: string;
  windows: number;
  doors: number;
  sliders: number;
  garageDoors: number;
  /** AC units to board (Dan's crew-entry "AC" opening type). */
  acUnits: number;
  otherOpenings: string;
  crew: string;
  additionalCrew: string;
  /** Hasp & lock count + per-lock combination (Dan's crew-entry locks section). */
  haspLocks: number;
  haspLockCombos: string[];
  /** Lock & chain count + per-lock combination. */
  chainLocks: number;
  chainLockCombos: string[];
  /**
   * Two-by-four lines (Dan's crew-entry "Two by Fours" block, section 04):
   * size, quantity, and lineal feet per line. Separate from openings and
   * NOT included in the opening total or the plywood-sheet estimate.
   */
  twoByFours: TwoByFourLine[];
  accessNotes: string;
  emailTo: string;
  textTo: string;
  /** Storage paths (invoice-attachments bucket) of job photos. */
  photos: string[];
  /**
   * EXIF capture time per photo, read at upload: storage path ->
   * raw "YYYY:MM:DD HH:MM:SS". Powers the per-photo timestamps and the
   * Start job / End job timeline on the PDFs.
   */
  photoTakenAt: Record<string, string>;
  /** Per-opening measurements, e.g. ["36x45"] — one entry per counted opening. */
  windowMeasurements: string[];
  doorMeasurements: string[];
  sliderMeasurements: string[];
  garageMeasurements: string[];
  acMeasurements: string[];
  /**
   * Dan, Dec 13: "How many?" quantity (1-30) per measurement row, parallel to
   * the measurement arrays above. Multiplies through opening count, measured
   * grand total, sheet estimate, breakdown, and cut list (one cut piece per
   * copy). Missing/short arrays mean 1 per row — see measurementQty.
   */
  windowMeasurementQtys: number[];
  doorMeasurementQtys: number[];
  sliderMeasurementQtys: number[];
  garageMeasurementQtys: number[];
  acMeasurementQtys: number[];
  /**
   * Dan, Dec 13: removed photos are kept here (thumbnail, removal time,
   * Restore, Delete forever) instead of being erased. Storage path plus the
   * ISO timestamp of when it was removed.
   */
  deletedPhotos: { path: string; removedAt: string }[];
  /**
   * Dan, Dec 13: three-way cut-list checkmarks saved with the job, keyed by
   * cutCheckKey. Values: 0 empty, 1 partial (half-filled amber), 2 full green.
   */
  cutChecks: Record<string, number>;
  /**
   * Dan, Dec 13: optional cancellation screenshot, information only — never
   * in the Pictures PDF. Storage path, '' when none. Undo cancel clears it.
   */
  cancellationPhoto: string;
  /**
   * Dan, Dec 13: permanent content key per picked photo (storage path ->
   * key), so sending the same photo again returns the existing photo
   * instead of a second copy.
   */
  photoKeys: Record<string, string>;
  /**
   * Dan, Dec 13: true once the job date was set by hand (typed, or read from
   * the call screenshot). A date never set by hand refreshes to the current
   * time at save instead of saving days stale.
   */
  jobDateTouched: boolean;
  /** Dan's Oct 26 "Mark invoiced" flag: green Invoiced badge on the job card. */
  invoiced: boolean;
  /**
   * Dan, Nov 7: ISO timestamp of when the job was cancelled, '' when the
   * job is not cancelled. Whole minutes from job start (invoice created_at)
   * to cancellation are computed from this — see boardUpCancelMinutes.
   */
  cancelledAt: string;
}

/**
 * One two-by-four line: standard size or Custom. Dan, Dec 13: a Custom line's
 * size is a Length (inches) box — type only the cut length in inches (e.g.
 * 52); it converts inches / 12 x quantity into lineal feet and displays as
 * "2x4x52". customLinealFeet is the legacy pre-Dec-13 field, kept as a
 * fallback for old jobs. customLengthInches is optional in the type only so
 * existing line literals keep typechecking; asBoardUpDetails always fills it.
 */
export interface TwoByFourLine {
  size: string;
  customLinealFeet: string;
  customLengthInches?: string;
  quantity: number;
}

export const TWO_BY_FOUR_SIZES = ['2 x 4 x 8', 'Custom'];

/** Lineal feet in one standard 2 x 4 x 8 board. */
export const TWO_BY_FOUR_STANDARD_FEET = 8;

/** Positive number parsed from a typed field, or null when blank/invalid. */
function positiveNumber(v: string | undefined): number | null {
  const n = parseFloat((v ?? '').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Two-by-four totals: total quantity, and total lineal feet (rounded to
 * 2dp). A standard board is 8 lineal feet. Dan, Dec 13: a Custom line
 * converts its Length (inches) as inches / 12 x quantity; old jobs with only
 * the legacy customLinealFeet fall back to feet x quantity. Lineal feet is
 * null only when a Custom line has neither inches nor legacy feet recorded.
 */
export function twoByFourTotals(lines: readonly TwoByFourLine[]): {
  quantity: number;
  linealFeet: number | null;
} {
  let quantity = 0;
  let linealFeet = 0;
  let unrecorded = false;
  for (const line of lines) {
    const q = Math.max(1, Math.min(30, Math.floor(line.quantity) || 1));
    quantity += q;
    if (line.size !== 'Custom') {
      linealFeet += q * TWO_BY_FOUR_STANDARD_FEET;
      continue;
    }
    const inches = positiveNumber(line.customLengthInches);
    const feet = positiveNumber(line.customLinealFeet);
    if (inches !== null) linealFeet += (inches / 12) * q;
    else if (feet !== null) linealFeet += feet * q;
    else unrecorded = true;
  }
  return { quantity, linealFeet: unrecorded ? null : Math.round(linealFeet * 100) / 100 };
}

/** One summary line per two-by-four entry, plus a totals line, for the
 * job-details output (SMS, email, PDF). Empty when no lines are entered.
 * Dan, Dec 13 display: "2x4: 1 - 2x4x78" for a custom length in inches,
 * standard boards read "2x4x8". */
export function twoByFourSummaryLines(d: BoardUpDetails): string[] {
  if (d.twoByFours.length === 0) return [];
  const lines = d.twoByFours.map((line) => {
    const q = Math.max(1, Math.min(30, Math.floor(line.quantity) || 1));
    if (line.size === 'Custom') {
      const inches = (line.customLengthInches ?? '').trim();
      if (positiveNumber(inches) !== null) return `2x4: ${q} - 2x4x${inches}`;
      const feet = line.customLinealFeet.trim();
      if (positiveNumber(feet) !== null) return `2x4: ${q} - Custom (${feet} lineal feet each)`;
      return `2x4: ${q} - Custom`;
    }
    return `2x4: ${q} - 2x4x8`;
  });
  const totals = twoByFourTotals(d.twoByFours);
  lines.push(
    totals.linealFeet === null
      ? `Two by Fours total: ${totals.quantity} · Lineal feet not recorded for a custom line`
      : `Two by Fours total: ${totals.quantity} · Total lineal feet: ${totals.linealFeet}`,
  );
  return lines;
}

/** Default "Email to" on new board-up jobs (Dan's address). */
export const DEFAULT_CREW_EMAIL = '4831104x@gmail.com';

/** One crew member's saved contact, from the boardup_crew table. */
export interface BoardUpCrewContact {
  id: string;
  name: string;
  phone: string;
  email: string;
}

/** Find a crew contact by name (case-insensitive). */
export function crewContactFor(name: string, contacts: BoardUpCrewContact[]): BoardUpCrewContact | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  return contacts.find((c) => c.name.trim().toLowerCase() === n) ?? null;
}

export const EMPTY_BOARDUP: BoardUpDetails = {
  cityName: '',
  otherCustomerName: '',
  callerName: '',
  callPhoto: '',
  callTime: '',
  streetAddress: '',
  city: '',
  state: 'Florida',
  jobTime: '',
  phone: '',
  caseNumber: '',
  requestingOfficer: '',
  propertyType: 'Single-family',
  serviceNeeded: 'Emergency board-up',
  urgency: 'Today',
  neededBy: '',
  referenceLink: 'https://aquick.kalekycomputer.com',
  windows: 0,
  doors: 0,
  sliders: 0,
  garageDoors: 0,
  acUnits: 0,
  otherOpenings: '',
  crew: 'Unassigned',
  additionalCrew: '',
  haspLocks: 0,
  haspLockCombos: [],
  chainLocks: 0,
  chainLockCombos: [],
  twoByFours: [],
  accessNotes: '',
  emailTo: DEFAULT_CREW_EMAIL,
  textTo: '',
  photos: [],
  photoTakenAt: {},
  windowMeasurements: [],
  doorMeasurements: [],
  sliderMeasurements: [],
  garageMeasurements: [],
  acMeasurements: [],
  windowMeasurementQtys: [],
  doorMeasurementQtys: [],
  sliderMeasurementQtys: [],
  garageMeasurementQtys: [],
  acMeasurementQtys: [],
  deletedPhotos: [],
  cutChecks: {},
  cancellationPhoto: '',
  photoKeys: {},
  jobDateTouched: false,
  invoiced: false,
  cancelledAt: '',
};

export const CITY_NAME_OPTIONS = [
  'City of Hallandale Beach',
  'City of Hollywood',
  'City of Lauderdale Lakes',
  'City of Lauderhill',
  'City of Miami Beach',
  'City of Miramar',
  'City of North Miami Beach',
  'City of Pompano Beach',
  'City of Tamarac',
  'Other',
];

export const CITY_OPTIONS = [
  'Hallandale Beach Florida',
  'Hollywood Florida',
  'Lauderdale Lakes Florida',
  'Lauderhill Florida',
  'Miami Beach Florida',
  'Miramar Florida',
  'North Miami Beach Florida',
  'Pompano Beach Florida',
  'Tamarac Florida',
  'Other',
];

export const PROPERTY_TYPE_OPTIONS = [
  'Single-family',
  'Condo / townhome',
  'Multi-unit',
  'Commercial',
  'Storefront',
  // Added for parity with Dan's crew-entry app (existing options kept).
  'Vacant lot / structure',
  'Other',
];

export const SERVICE_NEEDED_OPTIONS = [
  'Emergency board-up',
  'Hurricane / storm prep',
  'Post-storm secure',
  'Break-in secure',
  'Fire damage board-up',
  'Board removal',
  // Added for parity with Dan's crew-entry app (existing options kept).
  'Board up',
  'Re-board / repair',
  'Secure property',
  'Inspection / estimate',
  // Dan, Oct 27: "Open for inspection" as a service option.
  'Open for inspection',
  'Other',
];

export const URGENCY_OPTIONS = ['Emergency — dispatch now', 'Today', 'Scheduled', 'Not urgent'];

/** Retired urgency labels mapped to their replacements when reading old jobs. */
export const URGENCY_MIGRATIONS: Record<string, string> = {
  'Emergency — now': 'Emergency — dispatch now',
  'Within 24 hrs': 'Scheduled',
};

export const CREW_OPTIONS = ['Unassigned', 'Dan', 'Dale', 'Rob'];

/**
 * Preset W×H measurement dropdown options from Dan's crew-entry app.
 * Windows and doors get one combined W×H dropdown per opening; "Custom size"
 * (the default) leaves the adjacent text box free for typing any size.
 */
export const CUSTOM_SIZE_OPTION = 'Custom size';
export const WINDOW_MEASUREMENT_PRESETS = [
  '36x50',
  '36.25x50',
  '36.5x50',
  '36.75x50',
  '37x48',
  '37.25x48',
  '37.5x48',
  '37.75x48',
];
export const DOOR_MEASUREMENT_PRESETS = [
  '36x80',
  '36.25x80',
  '36.5x80',
  '36.75x80',
  '37x80',
  '37.25x80',
  '37.5x80',
  '36x81',
  '36.25x81',
  '36.5x81',
  '36.75x81',
];

/** localStorage keys for cities added via the "Other" option (per device). */
export const BOARDUP_CUSTOM_CITY_NAMES_KEY = 'boardup_custom_city_names';
export const BOARDUP_CUSTOM_CITIES_KEY = 'boardup_custom_cities';

/** Photos per page in the board-up PDF photo section — matches the source app. */
export const PHOTOS_PER_PDF_PAGE = 4;

/** Split items into chunks of `size`; the last chunk may be smaller. */
export function chunkArray<T>(items: readonly T[], size: number): T[][] {
  if (!Number.isFinite(size) || size <= 0) return [];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Read remembered custom cities; safe outside the browser (tests/SSR). */
export function loadCustomCities(key: string): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim() !== '');
  } catch {
    return [];
  }
}

/** Built-in options plus remembered customs, deduped case-insensitively. */
export function withCustomCities(builtIn: readonly string[], custom: readonly string[]): string[] {
  const seen = new Set(builtIn.map((s) => s.toLowerCase()));
  const out = [...builtIn];
  for (const c of custom) {
    const t = c.trim();
    if (t !== '' && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      out.push(t);
    }
  }
  return out;
}

/**
 * Remember a new city name typed via "Other". Returns the updated custom list.
 * Dedupes case-insensitively against the built-in options and existing customs.
 */
export function rememberCustomCity(key: string, name: string, builtIn: readonly string[]): string[] {
  const t = name.trim();
  const current = loadCustomCities(key);
  if (t === '') return current;
  const seen = new Set([...builtIn, ...current].map((s) => s.toLowerCase()));
  if (seen.has(t.toLowerCase())) return current;
  const next = [...current, t];
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(next));
  } catch {
    /* storage unavailable — keep the in-memory list only */
  }
  return next;
}

/** Caption printed under every photo in the PDF: "123 Main St, Hollywood Florida". */
export function boardUpPhotoCaption(d: Pick<BoardUpDetails, 'streetAddress' | 'city'>): string {
  const street = d.streetAddress.trim();
  const city = d.city.trim();
  return city ? `${street}, ${city}` : street;
}

/** Filename-safe property address for the split PDFs, e.g. "1333 S Ocean Blvd, Apt, Lauderhill Florida". */
export function boardUpFilenameBase(d: Pick<BoardUpDetails, 'streetAddress' | 'city'>): string {
  const raw = boardUpPhotoCaption(d).trim() || 'boardup-job';
  return raw.replace(/[\\/:*?"<>|]/g, '-');
}

/** M-D-YYYY stamp for file names, from a YYYY-MM-DD job date (falls back to today). */
export function boardUpFileDate(invoiceDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((invoiceDate || '').trim());
  if (m) return `${parseInt(m[2], 10)}-${parseInt(m[3], 10)}-${m[1]}`;
  const t = new Date();
  return `${t.getMonth() + 1}-${t.getDate()}-${t.getFullYear()}`;
}

/**
 * Full PDF file name, e.g.
 * "Aquick Job 10-13-2026 - 123 Main St, Miramar Florida - job information.pdf".
 */
export function boardUpPdfFilename(
  d: Pick<BoardUpDetails, 'streetAddress' | 'city'>,
  invoiceDate: string,
  kind: 'job information' | 'photos' | 'condensed',
): string {
  return `Aquick Job ${boardUpFileDate(invoiceDate)} - ${boardUpFilenameBase(d)} - ${kind}.pdf`;
}

export const BOARDUP_FORMULA_NOTE =
  'Estimate uses 12 sq ft/window, 21/door, 32/slider, 64/garage, 12/AC + 15% waste. Planning only — measure on site.';

/** Keeps a measurement array the same length as its opening count. */
export function syncMeasurementCount(count: number, arr: string[]): string[] {
  const next = arr.slice(0, count);
  while (next.length < count) next.push('');
  return next;
}

/** Keeps a "How many?" quantity array the same length as its opening count,
 * padding new rows with 1 (Dan, Dec 13: quantity dropdown, 1 to 30). */
export function syncMeasurementQtyCount(count: number, arr: number[]): number[] {
  const next = arr.slice(0, count);
  while (next.length < count) next.push(1);
  return next;
}

/** "How many?" for measurement row i: the stored quantity clamped to a
 * whole 1-30, defaulting to 1 when the row has none recorded. */
export function measurementQty(qtys: readonly number[] | undefined, i: number): number {
  const q = qtys?.[i];
  if (typeof q !== 'number' || !Number.isFinite(q)) return 1;
  return Math.max(1, Math.min(30, Math.floor(q) || 1));
}

export interface EffectiveOpeningCounts {
  windows: number;
  doors: number;
  sliders: number;
  garageDoors: number;
  acUnits: number;
  total: number;
}

/**
 * Opening counts with each measurement row's "How many?" quantity multiplied
 * in (Dan, Dec 13). Per type, iterate max(stepper count, measurement rows)
 * rows summing quantities — rows past the quantity array count 1 each, so
 * unmeasured openings still count once, and measurement rows beyond the
 * stepper count still count their copies.
 */
export function effectiveOpeningCounts(
  d: Pick<
    BoardUpDetails,
    | 'windows' | 'doors' | 'sliders' | 'garageDoors' | 'acUnits'
    | 'windowMeasurements' | 'doorMeasurements' | 'sliderMeasurements'
    | 'garageMeasurements' | 'acMeasurements'
    | 'windowMeasurementQtys' | 'doorMeasurementQtys' | 'sliderMeasurementQtys'
    | 'garageMeasurementQtys' | 'acMeasurementQtys'
  >,
): EffectiveOpeningCounts {
  const countFor = (count: number, rows: readonly string[], qtys: readonly number[]): number => {
    const n = Math.max(Math.max(0, Math.floor(count) || 0), rows.length);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += measurementQty(qtys, i);
    return sum;
  };
  const windows = countFor(d.windows, d.windowMeasurements, d.windowMeasurementQtys);
  const doors = countFor(d.doors, d.doorMeasurements, d.doorMeasurementQtys);
  const sliders = countFor(d.sliders, d.sliderMeasurements, d.sliderMeasurementQtys);
  const garageDoors = countFor(d.garageDoors, d.garageMeasurements, d.garageMeasurementQtys);
  const acUnits = countFor(d.acUnits, d.acMeasurements, d.acMeasurementQtys);
  return { windows, doors, sliders, garageDoors, acUnits, total: windows + doors + sliders + garageDoors + acUnits };
}

/** One summary line per opening type that has any measurements, e.g.
 * "Window measurements: 36x45, 40x60". A "How many?" quantity above 1 is
 * appended to its size, e.g. "36x45 x3" (Dan, Dec 13). */
export function measurementSummaryLines(d: BoardUpDetails): string[] {
  const groups: [string, string[], number[]][] = [
    ['Window', d.windowMeasurements, d.windowMeasurementQtys],
    ['Door', d.doorMeasurements, d.doorMeasurementQtys],
    ['Slider / patio', d.sliderMeasurements, d.sliderMeasurementQtys],
    ['Garage door', d.garageMeasurements, d.garageMeasurementQtys],
    ['AC', d.acMeasurements, d.acMeasurementQtys],
  ];
  return groups
    .map(([label, arr, qtys]) => {
      const vals = arr
        .map((s, i) => {
          const v = s.trim();
          if (!v) return '';
          const q = measurementQty(qtys, i);
          return q > 1 ? `${v} x${q}` : v;
        })
        .filter(Boolean);
      return vals.length > 0 ? `${label} measurements: ${vals.join(', ')}` : null;
    })
    .filter((l): l is string => l !== null);
}

/** One summary line per lock type that has any combinations, e.g. "Hasp & lock combos: 4419, 8820". */
export function lockSummaryLines(d: Pick<BoardUpDetails, 'haspLockCombos' | 'chainLockCombos'>): string[] {
  const groups: [string, string[]][] = [
    ['Hasp & lock', d.haspLockCombos],
    ['Lock & chain', d.chainLockCombos],
  ];
  return groups
    .map(([label, arr]) => {
      const vals = arr.map((s) => s.trim()).filter(Boolean);
      return vals.length > 0 ? `${label} combos: ${vals.join(', ')}` : null;
    })
    .filter((l): l is string => l !== null);
}
/** Sq ft per opening type, matching the source app. */
const SQFT = { windows: 12, doors: 21, sliders: 32, garageDoors: 64, acUnits: 12 } as const;
const WASTE_FACTOR = 1.15;
const SHEET_SQFT = 32; // a 4x8 plywood sheet

export interface BoardUpEstimate {
  /** Raw covered sq ft before waste. */
  rawSqft: number;
  /**
   * Displayed SQ FT COVER: the raw sum with NO waste applied, matching the
   * source app (waste only goes into the sheet count).
   */
  sqftCover: number;
  /** 4x8 sheets needed: raw sq ft + 15% waste, rounded up. */
  sheets: number;
}

export function estimateBoardUp(
  windows: number,
  doors: number,
  sliders: number,
  garageDoors: number,
  acUnits = 0,
): BoardUpEstimate {
  const w = Math.max(0, Math.floor(windows) || 0);
  const d = Math.max(0, Math.floor(doors) || 0);
  const s = Math.max(0, Math.floor(sliders) || 0);
  const g = Math.max(0, Math.floor(garageDoors) || 0);
  const a = Math.max(0, Math.floor(acUnits) || 0);
  const rawSqft = w * SQFT.windows + d * SQFT.doors + s * SQFT.sliders + g * SQFT.garageDoors + a * SQFT.acUnits;
  const sheets = Math.ceil((rawSqft * WASTE_FACTOR) / SHEET_SQFT);
  return { rawSqft, sqftCover: rawSqft, sheets };
}

/** Totals measured from the actual W×H sizes entered, mirroring Dan's
 * crew-entry "Measurement grand total": every W×H pair is rounded UP to a
 * whole square inch, then added. Non-W×H entries are ignored. This is
 * separate from the flat-rate SQ FT COVER estimate above and does not
 * replace it. */
export interface MeasuredTotals {
  /** Sum of per-pair rounded-up square inches. */
  sqIn: number;
  /** sqIn / 144. */
  sqFt: number;
  /** Number of W×H pairs that contributed. */
  pairs: number;
}

/** Parse a "36x45" / "36.25 x 50" measurement, or null when blank/unparseable. */
function parseMeasurement(m: string | undefined): { w: number; h: number } | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*$/i.exec(m ?? '');
  if (!match) return null;
  return { w: parseFloat(match[1]), h: parseFloat(match[2]) };
}

/**
 * Measured grand total. Dan, Dec 13: `quantities` is a parallel
 * array-of-arrays of "How many?" values — each pair's rounded-up square
 * inches are multiplied by its quantity, and pairs counts copies. Lists
 * without a quantities entry (e.g. Other-opening sizes) count 1 each, so
 * omitting `quantities` keeps the pre-Dec-13 behaviour exactly.
 */
export function measuredTotals(
  measurements: readonly (readonly string[])[],
  quantities?: readonly (readonly number[])[],
): MeasuredTotals {
  let sqIn = 0;
  let pairs = 0;
  measurements.forEach((list, li) => {
    list.forEach((m, i) => {
      const parsed = parseMeasurement(m);
      if (!parsed) return;
      const q = measurementQty(quantities?.[li], i);
      sqIn += Math.ceil(parsed.w * parsed.h) * q;
      pairs += q;
    });
  });
  return { sqIn, sqFt: sqIn / 144, pairs };
}

/** Dan, Oct 28: number-picker ranges per opening type, [width, height] in inches. */
export const MEASUREMENT_RANGES: Record<
  'windows' | 'doors' | 'sliders' | 'garageDoors' | 'acUnits',
  { w: [number, number]; h: [number, number] }
> = {
  windows: { w: [24, 75], h: [25, 80] },
  doors: { w: [24, 48], h: [60, 96] },
  sliders: { w: [30, 96], h: [80, 96] },
  garageDoors: { w: [48, 250], h: [80, 96] },
  acUnits: { w: [20, 48], h: [12, 48] },
};

/**
 * Dan, Oct 26: a size typed in "Other opening information" counts toward the
 * measured grand total, same rounding rule as every other opening. Extracts
 * every W×H pair found in the free text (e.g. "18 x 16 display board").
 */
export function otherOpeningSizes(text: string): string[] {
  const out: string[] = [];
  const re = /(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text ?? '')) !== null) out.push(`${m[1]}x${m[2]}`);
  return out;
}

/** One plywood piece, from a measurement, before any oversize split. */
export interface CutPiece {
  label: string;
  w: number;
  h: number;
}

/** Measurement groups in display order: label, sizes, "How many?" quantities. */
function measurementGroups(
  d: Pick<
    BoardUpDetails,
    | 'windowMeasurements' | 'doorMeasurements' | 'sliderMeasurements'
    | 'garageMeasurements' | 'acMeasurements'
    | 'windowMeasurementQtys' | 'doorMeasurementQtys' | 'sliderMeasurementQtys'
    | 'garageMeasurementQtys' | 'acMeasurementQtys'
  >,
): [string, string[], number[]][] {
  return [
    ['Window', d.windowMeasurements, d.windowMeasurementQtys],
    ['Door', d.doorMeasurements, d.doorMeasurementQtys],
    ['Slider', d.sliderMeasurements, d.sliderMeasurementQtys],
    ['Garage door', d.garageMeasurements, d.garageMeasurementQtys],
    ['AC', d.acMeasurements, d.acMeasurementQtys],
  ];
}

/**
 * Cut-list pieces from every measurement on the job (Dan, Dec 13): each
 * parseable measurement is replicated once per "How many?" copy, copies
 * repeating the same label ("Window 1" three times for a quantity of 3),
 * plus sizes found in Other opening information as "Other 1", "Other 2", …
 * Blank/unparseable rows are skipped. Feed the result to buildCutList.
 */
export function buildBoardUpCutPieces(
  d: Pick<
    BoardUpDetails,
    | 'windowMeasurements' | 'doorMeasurements' | 'sliderMeasurements'
    | 'garageMeasurements' | 'acMeasurements'
    | 'windowMeasurementQtys' | 'doorMeasurementQtys' | 'sliderMeasurementQtys'
    | 'garageMeasurementQtys' | 'acMeasurementQtys'
    | 'otherOpenings'
  >,
): CutPiece[] {
  const pieces: CutPiece[] = [];
  for (const [label, arr, qtys] of measurementGroups(d)) {
    arr.forEach((m, i) => {
      const parsed = parseMeasurement(m);
      if (!parsed) return;
      const q = measurementQty(qtys, i);
      for (let copy = 0; copy < q; copy++) {
        pieces.push({ label: `${label} ${i + 1}`, w: parsed.w, h: parsed.h });
      }
    });
  }
  otherOpeningSizes(d.otherOpenings).forEach((m, i) => {
    const parsed = parseMeasurement(m);
    if (parsed) pieces.push({ label: `Other ${i + 1}`, w: parsed.w, h: parsed.h });
  });
  return pieces;
}

export interface MeasurementBreakdownEntry {
  label: string;
  size: string;
  qty: number;
  /** ceil(w x h) x qty, square inches. */
  areaSqIn: number;
}

/**
 * Every parseable measurement with its quantity and area, for Dan's
 * Dec 13 Show details / Hide details breakdown. Includes sizes found in
 * Other opening information (quantity 1). Areas sum to the measured grand
 * total when the same measurements feed measuredTotals.
 */
export function measurementBreakdown(
  d: Pick<
    BoardUpDetails,
    | 'windowMeasurements' | 'doorMeasurements' | 'sliderMeasurements'
    | 'garageMeasurements' | 'acMeasurements'
    | 'windowMeasurementQtys' | 'doorMeasurementQtys' | 'sliderMeasurementQtys'
    | 'garageMeasurementQtys' | 'acMeasurementQtys'
    | 'otherOpenings'
  >,
): MeasurementBreakdownEntry[] {
  const out: MeasurementBreakdownEntry[] = [];
  for (const [label, arr, qtys] of measurementGroups(d)) {
    arr.forEach((m, i) => {
      const parsed = parseMeasurement(m);
      if (!parsed) return;
      const qty = measurementQty(qtys, i);
      out.push({
        label: `${label} ${i + 1}`,
        size: m.trim(),
        qty,
        areaSqIn: Math.ceil(parsed.w * parsed.h) * qty,
      });
    });
  }
  otherOpeningSizes(d.otherOpenings).forEach((m, i) => {
    const parsed = parseMeasurement(m);
    if (!parsed) return;
    out.push({ label: `Other ${i + 1}`, size: m, qty: 1, areaSqIn: Math.ceil(parsed.w * parsed.h) });
  });
  return out;
}

export interface CutPlacement extends CutPiece {
  part: number;
  partCount: number;
  x: number;
  y: number;
}

export interface CutList {
  sheets: CutPlacement[][];
  /** Openings that had to be split, with their part count. */
  oversized: { label: string; size: string; partCount: number }[];
  pieces: number;
}

/**
 * Dan, Oct 26/28: real nesting cut list for 4x8 (48x96 in) sheets, matching
 * Dan's saving-app algorithm exactly (verified against his source zip,
 * AQ-2026-10-28-0754, Oct 28, 2026). Pieces may be turned either way.
 * An opening bigger than one sheet is split into sheet-sized grid parts:
 * both orientations are tried, the grid with more full-sheet parts wins,
 * then fewer parts, then the opening's own orientation. E.g. a 162x96
 * garage door becomes 48x96, 48x96, 48x66, 48x66 (not four equal parts).
 * Nesting is maximal-rectangles, best short-side fit across ALL sheets.
 * This is planning only and does NOT replace the flat-rate SQ FT COVER /
 * sheets estimate above, which stays as-is.
 */
export function buildCutList(pieces: readonly CutPiece[]): CutList {
  const SHEET_W = 48;
  const SHEET_H = 96;
  const EPS = 1e-9;
  type Part = CutPiece & { part: number; partCount: number };
  const fitsOneSheet = (w: number, h: number) =>
    (w <= SHEET_W && h <= SHEET_H) || (h <= SHEET_W && w <= SHEET_H);
  const splitGrid = (label: string, w: number, h: number): Part[] => {
    const cols = Math.ceil(w / SHEET_W - EPS);
    const rows = Math.ceil(h / SHEET_H - EPS);
    const raw: { w: number; h: number }[] = [];
    for (let row = 0; row < rows; row++) {
      const ch = Math.min(SHEET_H, h - row * SHEET_H);
      for (let col = 0; col < cols; col++) {
        const cw = Math.min(SHEET_W, w - col * SHEET_W);
        if (cw > EPS && ch > EPS) raw.push({ w: cw, h: ch });
      }
    }
    return raw.map((r, i) => ({ label, w: r.w, h: r.h, part: i + 1, partCount: raw.length }));
  };
  const splitOversized = (p: CutPiece): Part[] => {
    const first = splitGrid(p.label, p.w, p.h);
    const second = splitGrid(p.label, p.h, p.w);
    if (!first.length) return second;
    if (!second.length) return first;
    const fullArea = (parts: Part[]) =>
      parts.reduce((t, q) => t + (Math.abs(q.w - SHEET_W) < EPS && Math.abs(q.h - SHEET_H) < EPS ? q.w * q.h : 0), 0);
    const f1 = fullArea(first);
    const f2 = fullArea(second);
    if (f2 !== f1) return f2 > f1 ? second : first;
    if (second.length !== first.length) return second.length < first.length ? second : first;
    return first;
  };
  const oversized: CutList['oversized'] = [];
  const layout: Part[] = [];
  for (const p of pieces) {
    if (!(p.w > 0 && p.h > 0)) continue;
    if (fitsOneSheet(p.w, p.h)) { layout.push({ ...p, part: 1, partCount: 1 }); continue; }
    const parts = splitOversized(p);
    oversized.push({ label: p.label, size: `${p.w}x${p.h}`, partCount: parts.length });
    layout.push(...parts);
  }
  // Largest area first, then longest side — Dan's order.
  const sorted = [...layout].sort((a, b) => (b.w * b.h - a.w * a.h) || (Math.max(b.w, b.h) - Math.max(a.w, a.h)));
  type FreeRect = { x: number; y: number; w: number; h: number };
  type SheetState = { free: FreeRect[]; pieces: CutPlacement[] };
  const sheets: SheetState[] = [];
  const splitFree = (sheet: SheetState, placed: FreeRect) => {
    const next: FreeRect[] = [];
    for (const r of sheet.free) {
      const overlaps = placed.x < r.x + r.w - EPS && placed.x + placed.w > r.x + EPS && placed.y < r.y + r.h - EPS && placed.y + placed.h > r.y + EPS;
      if (!overlaps) { next.push(r); continue; }
      if (placed.x > r.x + EPS) next.push({ x: r.x, y: r.y, w: placed.x - r.x, h: r.h });
      if (placed.x + placed.w < r.x + r.w - EPS) next.push({ x: placed.x + placed.w, y: r.y, w: r.x + r.w - (placed.x + placed.w), h: r.h });
      if (placed.y > r.y + EPS) next.push({ x: r.x, y: r.y, w: r.w, h: placed.y - r.y });
      if (placed.y + placed.h < r.y + r.h - EPS) next.push({ x: r.x, y: placed.y + placed.h, w: r.w, h: r.y + r.h - (placed.y + placed.h) });
    }
    sheet.free = next.filter((r, i) => {
      if (r.w <= EPS || r.h <= EPS) return false;
      return !next.some((o, j) => {
        if (j === i) return false;
        const contained = r.x >= o.x - EPS && r.y >= o.y - EPS && r.x + r.w <= o.x + o.w + EPS && r.y + r.h <= o.y + o.h + EPS;
        if (!contained) return false;
        const oa = o.w * o.h; const ra = r.w * r.h;
        return oa > ra + EPS || (Math.abs(oa - ra) <= EPS && j < i);
      });
    });
  };
  for (const piece of sorted) {
    type Cand = { sheetIndex: number; r: FreeRect; w: number; h: number; shortSide: number; waste: number };
    const cands: Cand[] = [];
    sheets.forEach((sheet, si) => {
      for (const r of sheet.free) {
        const dims = piece.w === piece.h ? [[piece.w, piece.h]] as const : [[piece.w, piece.h], [piece.h, piece.w]] as const;
        for (const [w, h] of dims) {
          if (w > r.w + EPS || h > r.h + EPS) continue;
          cands.push({ sheetIndex: si, r, w, h, shortSide: Math.min(r.w - w, r.h - h), waste: r.w * r.h - w * h });
        }
      }
    });
    cands.sort((a, b) => (a.shortSide - b.shortSide) || (a.waste - b.waste));
    let best = cands[0];
    if (!best) {
      sheets.push({ free: [{ x: 0, y: 0, w: SHEET_W, h: SHEET_H }], pieces: [] });
      const si = sheets.length - 1;
      const fits = piece.w <= SHEET_W && piece.h <= SHEET_H;
      const w = fits ? piece.w : piece.h; const h = fits ? piece.h : piece.w;
      best = { sheetIndex: si, r: { x: 0, y: 0, w: SHEET_W, h: SHEET_H }, w, h, shortSide: 0, waste: 0 };
    }
    const sheet = sheets[best.sheetIndex]!;
    sheet.pieces.push({ ...piece, x: best.r.x, y: best.r.y, w: best.w, h: best.h });
    splitFree(sheet, { x: best.r.x, y: best.r.y, w: best.w, h: best.h });
  }
  return { sheets: sheets.map((s) => s.pieces), oversized, pieces: pieces.length };
}

function fmtDateTime(v: string): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Display form of an ISO / datetime-local timestamp, '—' when blank or invalid. */
export function formatBoardUpDateTime(v: string): string {
  return fmtDateTime(v);
}

/**
 * Dan, Nov 7: whole minutes from when the job started (invoice created_at,
 * the timeline's "First input") to when it was cancelled. Null when either
 * timestamp is missing or invalid, or the cancellation predates the start.
 */
export function boardUpCancelMinutes(
  jobStartIso: string | null | undefined,
  cancelledAt: string,
): number | null {
  if (!jobStartIso || !cancelledAt) return null;
  const start = new Date(jobStartIso).getTime();
  const cancelled = new Date(cancelledAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(cancelled) || cancelled < start) return null;
  return Math.floor((cancelled - start) / 60000);
}

/**
 * Dan, Dec 13: response time — whole minutes from the call time to the
 * first (earliest) job photo's EXIF capture time. callTime is the
 * datetime-local value ("YYYY-MM-DDTHH:mm", seconds/ISO offset tolerated);
 * photoTakenAt values are raw EXIF "YYYY:MM:DD HH:MM:SS". Both are read as
 * local wall-clock time. Null when either side is missing/unparseable or
 * the first photo predates the call.
 */
export function boardUpResponseMinutes(
  callTime: string,
  photoTakenAt: Record<string, string>,
): number | null {
  const call = parseCallTime(callTime);
  if (call === null) return null;
  let earliest: number | null = null;
  for (const v of Object.values(photoTakenAt ?? {})) {
    const t = parseExifTime(v);
    if (t !== null && (earliest === null || t < earliest)) earliest = t;
  }
  if (earliest === null || earliest < call) return null;
  return Math.floor((earliest - call) / 60000);
}

/** Local wall-clock epoch ms for a datetime-local / ISO call time, or null. */
function parseCallTime(v: string): number | null {
  const s = (v ?? '').trim();
  if (!s) return null;
  // An explicit offset/Z means the string already pins an instant.
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const t = new Date(s).getTime();
    return Number.isNaN(t) ? null : t;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s);
  if (!m) return null;
  return localEpoch(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0));
}

/** Local wall-clock epoch ms for a raw EXIF "YYYY:MM:DD HH:MM:SS", or null. */
function parseExifTime(v: string): number | null {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?$/.exec((v ?? '').trim());
  if (!m) return null;
  return localEpoch(+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] ?? 0));
}

/** Epoch ms for local date/time parts; null when a part is out of range
 * (Date would otherwise roll e.g. month 13 into the next year). */
function localEpoch(y: number, mo: number, d: number, h: number, mi: number, s: number): number | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
  const date = new Date(y, mo - 1, d, h, mi, s);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date.getTime();
}

/**
 * Dan, Dec 13: tap-through Waze navigation link for a job address, used on
 * History cards and under Street address in the form. City values look like
 * "Hollywood Florida", so the trailing state is stripped before the state
 * field is appended — "123 Main St, Hollywood, Florida", never doubled.
 */
export function wazeUrl(streetAddress: string, city: string, state: string): string {
  const st = state.trim() || 'Florida';
  const cityName = city
    .trim()
    .replace(/^Other$/i, '')
    .replace(/,?\s+Florida$/i, '')
    .replace(new RegExp(`,?\\s+${st.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), '')
    .trim();
  const query = [streetAddress.trim(), cityName, st].filter(Boolean).join(', ');
  return `https://waze.com/ul?q=${encodeURIComponent(query)}&navigate=yes`;
}

/**
 * Stable key for a cut-list piece's three-way checkmark (Dan, Dec 13),
 * stored in BoardUpDetails.cutChecks. part/partCount identify a split part
 * of an oversized opening (1/1 when unsplit); occurrence distinguishes
 * identical pieces — e.g. the copies of a "How many?" quantity, which share
 * label and size. Callers number occurrences in cut-list order.
 */
export function cutCheckKey(
  label: string,
  w: number,
  h: number,
  part: number,
  partCount: number,
  occurrence: number,
): string {
  return `${label}|${w}x${h}|${part}/${partCount}|${occurrence}`;
}

export interface BoardUpOutputOptions {
  /** ISO timestamp of when the job came in (invoice created_at); defaults to now. */
  jobDateTime?: string | null;
}

/**
 * Robert's 12-line board-up output layout, in order: Date and time, City name,
 * Address, City and state, Phone number, Case, Requesting officer and badge,
 * Structure type, Type of board up, When needed, Crew, Job details.
 * Shared by the SMS text, the email summary, and the PDF job sheet so all
 * three read identically.
 */
export function boardUpOutputRows(d: BoardUpDetails, opts: BoardUpOutputOptions = {}): [string, string][] {
  // Dan, Dec 13: "How many?" quantities multiply through the opening count
  // and the sheet estimate.
  const counts = effectiveOpeningCounts(d);
  const est = estimateBoardUp(counts.windows, counts.doors, counts.sliders, counts.garageDoors, counts.acUnits);
  const total = counts.total;
  const cityState = d.city
    ? `${d.city.replace(/ Florida$/, '')}, ${d.state.trim() || 'Florida'}`
    : '';
  // "Date and time": when a job time was entered, pair it with the job's
  // date (from the caller-supplied timestamp); otherwise keep the old
  // created-at behaviour.
  const dateTimeValue = (() => {
    const base = opts.jobDateTime ?? new Date().toISOString();
    if (!d.jobTime.trim()) return base;
    const datePart = base.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? `${datePart}T${d.jobTime.trim()}` : base;
  })();
  const detailParts = [
    d.callerName.trim() ? `Caller: ${d.callerName.trim()}` : null,
    `${total} openings (${counts.windows}W ${counts.doors}D ${counts.sliders}S ${counts.garageDoors}G${
      counts.acUnits > 0 ? ` ${counts.acUnits}A` : ''
    }) — ${est.sheets} sheets est.`,
    ...measurementSummaryLines(d),
    ...lockSummaryLines(d),
    ...twoByFourSummaryLines(d),
    d.otherOpenings.trim() ? `Other openings: ${d.otherOpenings.trim()}` : null,
    d.accessNotes.trim() ? `Notes: ${d.accessNotes.trim()}` : null,
  ].filter((p): p is string => p !== null);
  return [
    ['Date and time', fmtDateTime(dateTimeValue)],
    ['City name', d.cityName.trim()],
    ['Address', d.streetAddress.trim()],
    ['City and state', cityState],
    ['Phone number', d.phone.trim()],
    ['Case', d.caseNumber.trim()],
    ['Requesting officer and badge', d.requestingOfficer.trim()],
    ['Structure type', d.propertyType],
    ['Type of board up', d.serviceNeeded],
    ['When needed', `${d.urgency}${d.neededBy ? ` (needed by ${fmtDateTime(d.neededBy)})` : ''}`],
    ['Crew', `${d.crew}${d.additionalCrew.trim() ? ` + ${d.additionalCrew.trim()}` : ''}`],
    ['Job details', detailParts.join('\n')],
  ];
}

/** Renders the 12 labeled rows as plain text; Job details spans multiple lines. */
function renderBoardUpText(header: string, d: BoardUpDetails, opts: BoardUpOutputOptions, tail: string[]): string {
  const lines = [header];
  for (const [label, value] of boardUpOutputRows(d, opts)) {
    if (value === '') continue;
    if (label === 'Job details') {
      lines.push(`${label}:`);
      lines.push(...value.split('\n'));
    } else {
      lines.push(`${label}: ${value}`);
    }
  }
  lines.push(...tail);
  return lines.join('\n');
}

/**
 * Values-only job card for SMS: Robert's 12 fields in order, no labels —
 * just the field contents, one per line. Header and Ref link are kept.
 */
export function buildBoardUpSmsText(d: BoardUpDetails, opts: BoardUpOutputOptions = {}): string {
  const lines = ['AQUICK BOARD-UP'];
  for (const [, value] of boardUpOutputRows(d, opts)) {
    if (value === '') continue;
    lines.push(...value.split('\n'));
  }
  lines.push(`Ref: ${d.referenceLink || 'https://aquick.kalekycomputer.com'}`);
  return lines.join('\n');
}

/** One row of the board-up CSV export (Dan's "Download CSV"). */
export interface BoardUpCsvRow {
  /** Stored invoice_number, e.g. "QB-12" (prefix included). */
  jobNumber: string | null;
  completed: boolean;
  createdAt: string;
  details: BoardUpDetails;
}

function csvCell(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * CSV export of board-up jobs: one row per job with the 12 output fields plus
 * job number, sheet estimate, and done flag. Opens in Excel/Sheets.
 */
export function buildBoardUpCsv(rows: BoardUpCsvRow[]): string {
  const header = [
    'Job', 'Done', 'Date and time', 'City name', 'Address', 'City and state',
    'Phone number', 'Case', 'Requesting officer and badge', 'Structure type',
    'Type of board up', 'When needed', 'Crew', 'Caller', 'Openings', 'Measurements',
    'Locks', 'Sheets est.', 'Notes', 'Two by Fours', 'Invoiced', 'Call time', 'Cancelled',
  ];
  const lines = [header.join(',')];
  for (const r of rows) {
    const d = r.details;
    const counts = effectiveOpeningCounts(d);
    const est = estimateBoardUp(counts.windows, counts.doors, counts.sliders, counts.garageDoors, counts.acUnits);
    const total = counts.total;
    const cityState = d.city
      ? `${d.city.replace(/ Florida$/, '')}, ${d.state.trim() || 'Florida'}`
      : '';
    lines.push(
      [
        r.jobNumber ?? '',
        r.completed ? 'Yes' : '',
        fmtDateTime(r.createdAt),
        d.cityName.trim(),
        d.streetAddress.trim(),
        cityState,
        d.phone.trim(),
        d.caseNumber.trim(),
        d.requestingOfficer.trim(),
        d.propertyType,
        d.serviceNeeded,
        `${d.urgency}${d.neededBy ? ` (needed by ${fmtDateTime(d.neededBy)})` : ''}`,
        `${d.crew}${d.additionalCrew.trim() ? ` + ${d.additionalCrew.trim()}` : ''}`,
        d.callerName.trim(),
        `${total} (${counts.windows}W ${counts.doors}D ${counts.sliders}S ${counts.garageDoors}G${
          counts.acUnits > 0 ? ` ${counts.acUnits}A` : ''
        })`,
        measurementSummaryLines(d).join('; '),
        lockSummaryLines(d).join('; '),
        String(est.sheets),
        d.accessNotes.trim(),
        twoByFourSummaryLines(d).join('; '),
        d.invoiced ? 'Yes' : '',
        d.callTime.trim() ? fmtDateTime(d.callTime) : '',
        d.cancelledAt.trim() ? fmtDateTime(d.cancelledAt) : '',
      ].map(csvCell).join(','),
    );
  }
  return lines.join('\n');
}

/** Plain-text job summary for mailto:/sms: bodies and the printed sheet. */
export function buildBoardUpSummary(
  d: BoardUpDetails,
  jobNumber: string | null,
  opts: BoardUpOutputOptions = {},
): string {
  const tail = [
    ...(d.photos.length > 0 ? [`Photos: ${d.photos.length} attached`] : []),
    `Ref: ${d.referenceLink || 'https://aquick.kalekycomputer.com'}`,
  ];
  return renderBoardUpText(`BOARD-UP JOB${jobNumber ? ` #${jobNumber}` : ''}`, d, opts, tail);
}

/** Type guard for boardup_details read back from the database. */
export function asBoardUpDetails(raw: unknown): BoardUpDetails {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_BOARDUP };
  const r = raw as Partial<BoardUpDetails>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
  const strArr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  /** EXIF capture times keyed by photo storage path; drops anything malformed. */
  const takenAtMap = (v: unknown): Record<string, string> => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (typeof val === 'string' && /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}(:\d{2})?$/.test(val)) out[k] = val;
    }
    return out;
  };
  /** "How many?" quantities parallel to a measurement array: each entry a
   * whole 1-30 (junk becomes 1, preserving row alignment). */
  const qtyArr = (v: unknown): number[] =>
    Array.isArray(v)
      ? v.map((x) =>
          typeof x === 'number' && Number.isFinite(x)
            ? Math.max(1, Math.min(30, Math.floor(x) || 1))
            : 1,
        )
      : [];
  /** Removed photos: keep {path, removedAt} entries with a real path. */
  const deletedPhotoArr = (v: unknown): { path: string; removedAt: string }[] =>
    Array.isArray(v)
      ? v.flatMap((x) => {
          if (!x || typeof x !== 'object') return [];
          const e = x as { path?: unknown; removedAt?: unknown };
          if (typeof e.path !== 'string' || e.path === '') return [];
          return [{ path: e.path, removedAt: typeof e.removedAt === 'string' ? e.removedAt : '' }];
        })
      : [];
  /** Cut checkmarks: only the three-way values 0 (empty), 1 (partial), 2 (full). */
  const cutCheckMap = (v: unknown): Record<string, number> => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, number> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (val === 0 || val === 1 || val === 2) out[k] = val;
    }
    return out;
  };
  /** Permanent photo content keys: storage path -> non-empty string key. */
  const photoKeyMap = (v: unknown): Record<string, string> => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (typeof val === 'string' && val !== '') out[k] = val;
    }
    return out;
  };
  /** Dropdown field: keep '' (unselected) or a known option, else the default. */
  const opt = (v: unknown, options: readonly string[], fallback: string) => {
    if (typeof v !== 'string' || v === '') return v === '' ? '' : fallback;
    return (options as readonly string[]).includes(v) ? v : fallback;
  };
  /** Map retired urgency labels to their replacements before validating. */
  const urgencyVal = typeof r.urgency === 'string' ? URGENCY_MIGRATIONS[r.urgency] ?? r.urgency : r.urgency;
  return {
    cityName: opt(r.cityName, withCustomCities(CITY_NAME_OPTIONS, loadCustomCities(BOARDUP_CUSTOM_CITY_NAMES_KEY)), ''),
    otherCustomerName: str(r.otherCustomerName),
    callerName: str(r.callerName),
    callPhoto: str(r.callPhoto),
    callTime: str(r.callTime),
    streetAddress: str(r.streetAddress),
    city: opt(r.city, withCustomCities(CITY_OPTIONS, loadCustomCities(BOARDUP_CUSTOM_CITIES_KEY)), ''),
    state: str(r.state, 'Florida'),
    jobTime: str(r.jobTime),
    phone: str(r.phone),
    caseNumber: str(r.caseNumber),
    requestingOfficer: str(r.requestingOfficer),
    propertyType: opt(r.propertyType, PROPERTY_TYPE_OPTIONS, 'Single-family'),
    serviceNeeded: opt(r.serviceNeeded, SERVICE_NEEDED_OPTIONS, 'Emergency board-up'),
    urgency: opt(urgencyVal, URGENCY_OPTIONS, 'Today'),
    neededBy: str(r.neededBy),
    referenceLink: str(r.referenceLink, 'https://aquick.kalekycomputer.com'),
    windows: num(r.windows),
    doors: num(r.doors),
    sliders: num(r.sliders),
    garageDoors: num(r.garageDoors),
    acUnits: num(r.acUnits),
    otherOpenings: str(r.otherOpenings),
    crew: str(r.crew) || 'Unassigned',
    additionalCrew: str(r.additionalCrew),
    haspLocks: num(r.haspLocks),
    haspLockCombos: strArr(r.haspLockCombos),
    chainLocks: num(r.chainLocks),
    chainLockCombos: strArr(r.chainLockCombos),
    twoByFours: Array.isArray(r.twoByFours)
      ? (r.twoByFours as unknown[]).map((line) => {
          const l = (line ?? {}) as Partial<TwoByFourLine>;
          return {
            size: TWO_BY_FOUR_SIZES.includes(typeof l.size === 'string' ? l.size : '')
              ? (l.size as string)
              : '2 x 4 x 8',
            customLinealFeet: typeof l.customLinealFeet === 'string' ? l.customLinealFeet : '',
            customLengthInches: typeof l.customLengthInches === 'string' ? l.customLengthInches : '',
            quantity:
              typeof l.quantity === 'number' && Number.isFinite(l.quantity)
                ? Math.max(1, Math.min(30, Math.floor(l.quantity)))
                : 1,
          };
        })
      : [],
    accessNotes: str(r.accessNotes),
    emailTo: str(r.emailTo),
    textTo: str(r.textTo),
    photos: strArr(r.photos),
    photoTakenAt: takenAtMap(r.photoTakenAt),
    windowMeasurements: strArr(r.windowMeasurements),
    doorMeasurements: strArr(r.doorMeasurements),
    sliderMeasurements: strArr(r.sliderMeasurements),
    garageMeasurements: strArr(r.garageMeasurements),
    acMeasurements: strArr(r.acMeasurements),
    windowMeasurementQtys: qtyArr(r.windowMeasurementQtys),
    doorMeasurementQtys: qtyArr(r.doorMeasurementQtys),
    sliderMeasurementQtys: qtyArr(r.sliderMeasurementQtys),
    garageMeasurementQtys: qtyArr(r.garageMeasurementQtys),
    acMeasurementQtys: qtyArr(r.acMeasurementQtys),
    deletedPhotos: deletedPhotoArr(r.deletedPhotos),
    cutChecks: cutCheckMap(r.cutChecks),
    cancellationPhoto: str(r.cancellationPhoto),
    photoKeys: photoKeyMap(r.photoKeys),
    jobDateTouched: r.jobDateTouched === true,
    invoiced: r.invoiced === true,
    cancelledAt: str(r.cancelledAt),
  };
}
