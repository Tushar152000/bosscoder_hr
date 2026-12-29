/**
 * Layout of the founders' employee workbook: turns portal records plus what the
 * sheet holds now into the Google Sheets requests that rewrite it. No I/O here —
 * see employee-sheet.ts.
 *
 *   Team view   BCA then BST, one block per department with a count
 *   Employees   one row per person, no headings between rows
 *   Left        people whose last working day has passed, or removed from the portal
 *   Changes     one line per move, new designation or corrected value
 *   Rules       what goes in each column (written once, then left alone)
 *   To fix      gaps found in the data, plus any rows people add themselves
 *   Lists       feeds the Department dropdown
 *
 * Sheet1, the original flat list with phone numbers, is kept up to date as well: see
 * rosterRequests.
 *
 * Only Team view and Sheet1 are shown; the rest are created hidden (View → Hidden sheets). They
 * must stay: Team view counts from Employees, and Left and Changes hold the history.
 *
 * Yellow = missing or doubtful, HR has to fill it. Blue = the portal's spelling was
 * changed to fit the fixed lists. Red row on Team view = not on the HR dashboard.
 */

export type Cell = string | number | null;

export interface WorkbookEmployee {
  employeeId: string;
  employeeCode: string | null;
  displayName: string;
  email: string;
  designation: string;
  department: string;
  company: string | null;
  charter: string | null;
  payrollCompany: string | null;
  /** YYYY-MM-DD, or null when not recorded. */
  joiningDate: string | null;
  exitDate: string | null;
  status: 'active' | 'on-notice' | 'left';
  phone: string | null;
  phoneOk: boolean;
  onLeaveToday: boolean;
  /** Who last saved the record; shown on Changes. */
  updatedByName: string | null;
}

/** Rows (without headers) as they are in the sheet now. */
export interface WorkbookState {
  employees: Cell[][];
  left: Cell[][];
  changes: Cell[][];
  toFix: Cell[][];
}

export const TEAMS = [
  'Leadership', 'Sales', 'Sales Operations', 'Marketing', 'Design', 'Video Editors', 'Product', 'Technology',
  'Placement + Tech', 'Placement', 'Operations', 'Human Resources', 'Finance', 'Instructor + SDE', 'Interns',
];

const CHARTERS = ['Overall', 'SDE (all)', 'Transformer', 'Evolve', 'DevOps', 'Data (all)', 'Data Engineering', 'GenAI + FDE', 'AIML'];

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Spellings seen in the portal → the fixed list. */
const CHARTER_ALIASES: Record<string, string> = {
  bst: 'Overall',
  sde: 'SDE (all)',
  sdetransformerevolvedevops: 'SDE (all)',
  data: 'Data (all)',
  dataaimlfdedegenai: 'Data (all)',
  de: 'Data Engineering',
  genai: 'GenAI + FDE',
  fdegenai: 'GenAI + FDE',
  genaiaiml: 'GenAI + FDE, AIML',
};
const TEAM_ALIASES: Record<string, string> = { salessde: 'Sales' };

const fromList = (list: string[]) => new Map(list.map((v) => [key(v), v]));
const CHARTER_BY_KEY = fromList(CHARTERS);
const TEAM_BY_KEY = fromList(TEAMS);

export function charterName(raw: string): string {
  const one = (s: string) => CHARTER_BY_KEY.get(key(s)) ?? CHARTER_ALIASES[key(s)];
  const parts = raw.split(',').map(one);
  return one(raw) ?? (parts.every(Boolean) ? parts.join(', ') : raw.trim());
}
export function teamName(raw: string): string {
  return TEAM_BY_KEY.get(key(raw)) ?? TEAM_ALIASES[key(raw)] ?? raw.trim();
}
export function designationName(raw: string): string {
  const s = raw.trim().replace(/^Sr\.?\s+/i, 'Senior ');
  return key(s) === 'businessdevelopment' ? 'Business Development Associate' : s;
}
const knownCharter = (s: string) => s.split(',').every((p) => CHARTER_BY_KEY.has(key(p)));

/** YYYY-MM-DD → the serial number Sheets stores dates as. */
export function serial(ymd: string): number {
  return Date.parse(`${ymd}T00:00:00Z`) / 86_400_000 + 25_569;
}

type Mark = 'missing' | 'adjusted' | undefined;
interface Row { cells: Cell[]; marks: Mark[]; notInPortal?: boolean }

// Column positions on Employees and Left.
const ID = 0, NAME = 1, EMAIL = 2, DESIGNATION = 3, TEAM = 4, COMPANY = 5, CHARTER = 6, PAYROLL = 7, JOINED = 8, COUNTED = 9, STATUS = 10, LAST_DAY = 11;
const EMPLOYEE_HEADERS = [
  'Emp ID', 'Name', 'Email', 'Designation', 'Department', 'Company', 'Charter', 'Payroll Run Company',
  'Joining Date', 'Counted In', 'Status', 'Last Working Day',
];
/** Edits to these get a line on Changes. */
const TRACKED = [ID, NAME, DESIGNATION, TEAM, COMPANY, CHARTER, PAYROLL, JOINED, COUNTED];

const text = (c: Cell | undefined) => String(c ?? '').trim();
const lower = (c: Cell | undefined) => text(c).toLowerCase();

function markRow(cells: Cell[], left: boolean): Mark[] {
  const marks: Mark[] = cells.map(() => undefined);
  for (const c of [ID, NAME, EMAIL, DESIGNATION, TEAM, COMPANY, CHARTER, PAYROLL, JOINED]) if (!text(cells[c])) marks[c] = 'missing';
  if (/^HR\d+$/i.test(text(cells[ID]))) marks[ID] = 'missing';
  if (!TEAMS.includes(text(cells[TEAM]))) marks[TEAM] = 'missing';
  if (!knownCharter(text(cells[CHARTER]))) marks[CHARTER] = 'missing';
  if (left && !text(cells[LAST_DAY])) marks[LAST_DAY] = 'missing';
  return marks;
}

function compareRows(a: Row, b: Row): number {
  const team = (r: Row) => (TEAMS.indexOf(text(r.cells[TEAM])) + TEAMS.length + 1) % (TEAMS.length + 1); // unknown teams last
  const joined = (r: Row) => (typeof r.cells[JOINED] === 'number' ? r.cells[JOINED] : Infinity);
  const [ja, jb] = [joined(a), joined(b)];
  return (
    text(a.cells[COUNTED]).localeCompare(text(b.cells[COUNTED])) ||
    team(a) - team(b) ||
    text(a.cells[TEAM]).localeCompare(text(b.cells[TEAM])) ||
    (ja === jb ? 0 : ja < jb ? -1 : 1) ||
    text(a.cells[NAME]).localeCompare(text(b.cells[NAME]))
  );
}

export interface WorkbookData {
  employees: Row[];
  left: Row[];
  changes: Cell[][];
  toFix: Cell[][];
}

/**
 * Work out every tab's rows.
 *
 * The portal wins on everything except:
 *  - Counted In, which the portal has no field for: the cell is kept until the
 *    person's company changes. Default: BST for BST, otherwise BCA.
 *  - Last Working Day on Left, for people the portal no longer has.
 *  - Rows with no Emp ID or no email that match nobody: people not in the portal yet.
 * A row with both that matches nobody was removed from the portal, so it goes to Left.
 */
export function buildWorkbook(
  people: WorkbookEmployee[],
  now: WorkbookState,
  opts: { today: string; logChanges: boolean },
): WorkbookData {
  const claimed = new Set<Cell[]>();
  const claim = (match: (r: Cell[]) => boolean) => {
    const row = [...now.employees, ...now.left].find((r) => !claimed.has(r) && match(r));
    if (row) claimed.add(row);
    return row;
  };
  // IDs first for everyone: the same email can be on two records.
  const current = new Map<WorkbookEmployee, Cell[] | undefined>();
  for (const p of people) current.set(p, claim((r) => !!text(r[ID]) && [p.employeeCode, p.employeeId].includes(text(r[ID]))));
  for (const p of people) if (!current.get(p)) current.set(p, claim((r) => !!text(r[EMAIL]) && lower(r[EMAIL]) === p.email.toLowerCase()));
  for (const p of people) {
    if (!current.get(p)) current.set(p, claim((r) => !text(r[ID]) && !text(r[EMAIL]) && lower(r[NAME]) === p.displayName.trim().toLowerCase()));
  }

  const employees: Row[] = [];
  const left: Row[] = [];
  const changes = now.changes.map((r) => [...r]);
  const respelled = { team: [] as string[], charter: [] as string[], designation: [] as string[] };
  const badPhone: string[] = [];

  for (const p of people) {
    const was = current.get(p);
    const gone = p.status === 'left' || (!!p.exitDate && p.exitDate < opts.today);
    const company = p.company ?? '';
    const keepCounted = was && text(was[COUNTED]) && (text(was[COMPANY]) === company || !text(was[COMPANY]) || !company);
    const cells: Cell[] = [
      p.employeeCode ?? p.employeeId, p.displayName, p.email, designationName(p.designation), teamName(p.department),
      company, charterName(p.charter ?? ''), p.payrollCompany ?? '',
      p.joiningDate ? serial(p.joiningDate) : '',
      keepCounted ? text(was[COUNTED]) : company === 'BST' ? 'BST' : 'BCA',
      gone ? 'Left' : p.onLeaveToday ? 'On leave' : p.status === 'on-notice' ? 'Serving notice' : 'Working',
      p.exitDate ? serial(p.exitDate) : gone ? was?.[LAST_DAY] ?? '' : '',
    ];
    const marks = markRow(cells, gone);
    const respell = (col: number, raw: string, names: string[]) => {
      if (!raw || cells[col] === raw.trim()) return;
      marks[col] ??= 'adjusted';
      if (!gone) names.push(p.displayName);
    };
    respell(DESIGNATION, p.designation, respelled.designation);
    respell(TEAM, p.department, respelled.team);
    respell(CHARTER, p.charter ?? '', respelled.charter);
    if (!gone && !p.phoneOk) badPhone.push(p.displayName);
    (gone ? left : employees).push({ cells, marks });

    if (was && opts.logChanges) {
      for (const col of TRACKED) {
        // Filling a blank isn't a change, it's completing the record.
        if (!text(was[col]) || text(was[col]) === text(cells[col])) continue;
        changes.push([
          serial(opts.today), cells[ID], p.displayName, EMPLOYEE_HEADERS[col], was[col], cells[col], p.updatedByName ?? 'HR Portal',
        ]);
      }
    }
  }

  const pad = (r: Cell[]) => EMPLOYEE_HEADERS.map((_, i) => r[i] ?? '');
  const activeEmails = new Set(employees.map((r) => lower(r.cells[EMAIL])));
  const notInPortal: string[] = [];
  for (const r of now.employees) {
    if (claimed.has(r)) continue;
    const cells = pad(r);
    if (text(cells[ID]) && text(cells[EMAIL])) {
      if (activeEmails.has(lower(cells[EMAIL]))) continue; // a duplicate record was removed; the person is still here
      cells[STATUS] = 'Left';
      left.push({ cells, marks: markRow(cells, true) });
    } else {
      employees.push({ cells, marks: markRow(cells, false), notInPortal: true });
      notInPortal.push(text(cells[NAME]));
    }
  }
  for (const r of now.left) {
    if (claimed.has(r)) continue;
    const cells = pad(r);
    if (text(cells[EMAIL]) && activeEmails.has(lower(cells[EMAIL]))) continue;
    left.push({ cells, marks: markRow(cells, true) });
  }
  employees.sort(compareRows);
  left.sort(compareRows);

  const names = (rows: Row[], test: (c: Cell[]) => boolean) => rows.filter((r) => test(r.cells)).map((r) => text(r.cells[NAME]));
  const inPortal = employees.filter((r) => text(r.cells[ID]));
  const checks: [title: string, who: string[], owner: string, how: string][] = [
    ['Add these people to the HR Portal', notInPortal, 'Shruti Jain', 'They are on Employees but have no portal record, so nothing about them updates by itself.'],
    ['Fill the last working day of people who left', names(left, (c) => !text(c[LAST_DAY])), 'Shruti Jain', 'Blank on Left. Pay for the last month depends on this date. Type it on Left if the person is no longer in the portal.'],
    ['Fill company, charter and payroll company', names(inPortal, (c) => !text(c[COMPANY]) || !text(c[CHARTER]) || !text(c[PAYROLL])), 'Charvi Madaan', 'Blank in the portal. Counted under BCA until the company is filled.'],
    ['Give a final Emp ID', names(employees, (c) => /^HR\d+$/i.test(text(c[ID]))), 'Charvi Madaan', 'They still have a temporary HR number.'],
    ['Use a department from the fixed list', [...new Set([...respelled.team, ...names(inPortal, (c) => !TEAMS.includes(text(c[TEAM])))])], 'Charvi Madaan', 'The portal has a department that is not on Rules.'],
    ['Use one spelling for charters', [...new Set([...respelled.charter, ...names(inPortal, (c) => !!text(c[CHARTER]) && !knownCharter(text(c[CHARTER])))])], 'Charvi Madaan', 'The portal spelling is not on Rules. The sheet already shows the fixed spelling where it is known (blue).'],
    ['Use one spelling for designations', respelled.designation, 'Charvi Madaan', 'The portal has "Sr." or an incomplete title. The sheet already shows the full one (blue).'],
    ['Correct phone numbers in the portal', badPhone, 'Charvi Madaan', 'The number is empty or not a valid mobile number.'],
  ];
  const bare = (c: Cell | undefined) => text(c).replace(/\s*\(\d+\)$/, '');
  const autoTitles = new Set(checks.map(([t]) => t));
  const owners = new Map(now.toFix.map((r) => [bare(r[1]), text(r[3])]));
  const toFix = [
    ...checks.filter(([, who]) => who.length).map(([t, who, owner, how]): Cell[] => [0, `${t} (${who.length})`, who.join(', '), owners.get(t) || owner, how]),
    ...now.toFix.filter((r) => !autoTitles.has(bare(r[1]))).map((r): Cell[] => [0, r[1] ?? '', r[2] ?? '', r[3] ?? '', r[4] ?? '']),
  ].map((r, i) => [i + 1, ...r.slice(1)]);

  return { employees, left, changes, toFix };
}

// ── Google Sheets requests ────────────────────────────────────────────────────

type Rgb = { red: number; green: number; blue: number };
const rgb = (hex: string): Rgb => ({
  red: parseInt(hex.slice(0, 2), 16) / 255, green: parseInt(hex.slice(2, 4), 16) / 255, blue: parseInt(hex.slice(4, 6), 16) / 255,
});
const NAVY = '1F3A5F', TEAM_BLUE = 'DCE6F1', GREY = 'F2F2F2', YELLOW = 'FFF2A8', BLUE = 'CFE8FF', RED = 'F4CCCC', NOTE = '595959';
const MARK_FILL = { missing: YELLOW, adjusted: BLUE };

interface CellData { userEnteredValue?: object; userEnteredFormat: object; dataValidation?: object }

interface Style { bold?: boolean; italic?: boolean; size?: number; color?: string; fill?: string; align?: 'LEFT' | 'CENTER'; date?: boolean; wrap?: boolean }

function cell(value: Cell, s: Style = {}, dataValidation?: object): CellData {
  const userEnteredValue =
    value === null || value === '' ? undefined
    : typeof value === 'number' ? { numberValue: value }
    : value.startsWith('=COUNT') ? { formulaValue: value }
    : { stringValue: value };
  return {
    userEnteredValue,
    userEnteredFormat: {
      textFormat: { fontFamily: 'Arial', fontSize: s.size ?? 10, bold: !!s.bold, italic: !!s.italic, foregroundColor: rgb(s.color ?? '000000') },
      verticalAlignment: s.wrap ? 'TOP' : 'MIDDLE',
      wrapStrategy: s.wrap ? 'WRAP' : 'OVERFLOW_CELL',
      ...(s.fill ? { backgroundColor: rgb(s.fill) } : {}),
      ...(s.align || s.date ? { horizontalAlignment: s.align ?? 'LEFT' } : {}),
      ...(s.date ? { numberFormat: { type: 'DATE', pattern: 'd mmm yyyy' } } : {}),
    },
    ...(dataValidation ? { dataValidation } : {}),
  };
}
const EDGE = { style: 'SOLID', color: rgb('A6A6A6') };
/** Boxes every cell; a heading row gets one box around the whole row. */
const bordered = (row: CellData[], heading: boolean): CellData[] =>
  row.map((c, i) => ({
    ...c,
    userEnteredFormat: {
      ...c.userEnteredFormat,
      borders: {
        top: EDGE, bottom: EDGE,
        ...(!heading || i === 0 ? { left: EDGE } : {}),
        ...(!heading || i === row.length - 1 ? { right: EDGE } : {}),
      },
    },
  }));
const line = (values: Cell[], s: Style = {}) => values.map((v) => cell(v, s));
const header = (names: string[]) => line(names, { bold: true, color: 'FFFFFF', fill: NAVY });
const note = (s: string) => [cell(s, { italic: true, color: NOTE })];

const oneOf = (...values: string[]) => ({
  condition: { type: 'ONE_OF_LIST', values: values.map((userEnteredValue) => ({ userEnteredValue })) }, strict: true, showCustomUi: true,
});
const VALIDATION: Record<number, object> = {
  [TEAM]: { condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: `=Lists!$A$2:$A$${TEAMS.length + 1}` }] }, strict: true, showCustomUi: true },
  [COMPANY]: oneOf('BCA', 'BST', 'Both'),
  [PAYROLL]: oneOf('BCA', 'BST'),
  [COUNTED]: oneOf('BCA', 'BST'),
  [STATUS]: oneOf('Working', 'On leave', 'Serving notice', 'Left'),
};

const fillOf = (m: Mark) => (m ? MARK_FILL[m] : undefined);
const personLine = (r: Row) =>
  r.cells.map((v, i) => cell(v, { fill: fillOf(r.marks[i]), date: i === JOINED || i === LAST_DAY }, VALIDATION[i]));

const TEAM_HEADERS = ['Emp ID', 'Name', 'Designation', 'Works for', 'Charter', 'Joining Date', 'Status', 'On HR Dashboard'];
const TEAM_COLUMNS = [ID, NAME, DESIGNATION, COMPANY, CHARTER, JOINED, STATUS];

function teamView(employees: Row[]): CellData[][] {
  const last = Math.max(employees.length + 1, 2);
  const range = (col: string) => `Employees!$${col}$2:$${col}$${last}`;
  const heading = (label: string, s: Style) => bordered(line([label, '', '', '', '', '', '', ''], { ...s, bold: true }), true);
  const count = (label: string, formula: string, fill: string) =>
    bordered(line(['', label, formula, '', '', '', '', ''], { bold: true, fill, align: 'CENTER' }), false);
  const out: CellData[][] = [bordered(line(TEAM_HEADERS, { bold: true, color: 'FFFFFF', fill: NAVY, align: 'CENTER' }), false)];
  for (const company of ['BCA', 'BST']) {
    const here = employees.filter((r) => r.cells[COUNTED] === company);
    out.push(heading(company, { size: 12, color: 'FFFFFF', fill: NAVY }));
    for (const team of new Set(here.map((r) => text(r.cells[TEAM])))) {
      out.push(heading(team || 'No department', { fill: TEAM_BLUE }));
      for (const r of here.filter((x) => text(x.cells[TEAM]) === team)) {
        const fill = r.notInPortal ? RED : undefined;
        out.push(bordered([
          ...TEAM_COLUMNS.map((c) => cell(r.cells[c], { fill: fill ?? fillOf(r.marks[c]), date: c === JOINED, align: 'CENTER' })),
          cell(r.notInPortal ? 'Not present' : 'Present', { fill, align: 'CENTER' }),
        ], false));
      }
      out.push(count(`${team || 'No department'} count`, `=COUNTIFS(${range('J')},"${company}",${range('E')},"${team.replace(/"/g, '""')}")`, GREY));
    }
    out.push(count(`${company} count`, `=COUNTIFS(${range('J')},"${company}")`, TEAM_BLUE), []);
  }
  out.push(count('Everyone', `=COUNTA(${range('B')})`, TEAM_BLUE));
  return out;
}

const RULES: string[][] = [
  ['Emp ID', 'One ID for life, given on the first day.', 'E and a number. No temporary HR numbers.'],
  ['Name', 'Full name, spelled as on the offer letter.', 'Text'],
  ['Email', 'Work email. Payroll and incentives match people by it.', 'One for each person'],
  ['Designation', 'Job title from one fixed list, with Senior written in full.', 'A list kept by HR'],
  ['Department', 'The team you group people in.', TEAMS.join(', ')],
  ['Company', 'Who the person works for.', 'BCA, BST, Both'],
  ['Charter', 'The course line. Use Overall where none applies, BST included.', `${CHARTERS.join(', ')}. Two can go with a comma.`],
  ['Payroll Run Company', 'The company that pays the salary.', 'BCA or BST'],
  ['Joining Date', 'First working day.', 'A real date'],
  ['Counted In', 'The one company a person is counted under, so people in Both are not counted twice. The portal has no field for it: change it on Employees and it stays.', 'BCA or BST'],
  ['Status', 'Where the person stands today. No reason for leave.', 'Working, On leave, Serving notice, Left'],
  ['Last Working Day', 'Filled as soon as the exit is agreed. Payroll works out paid days from it.', 'A real date, or empty'],
];
const RULE_NOTES = [
  '• One row for each person on Employees, with no headings or totals between rows. Team view does the grouping.',
  '• Nobody is deleted. After the last working day, the row moves to Left.',
  "• A move changes the person's row and adds a line on Changes.",
  '• Everyone on payroll is on the list: instructors, interns, SSMs and hostel staff too.',
  '• Pay, phone, bank details, ID numbers and home address stay out. Payroll takes them from the HR Portal.',
  '• The HR Portal fills the sheet. Corrections are made in the portal; typing over them here is undone at the next update.',
];

function rulesTab(): object[][] {
  return [
    header(['Column', 'What goes in it', 'Allowed values']),
    ...RULES.map((r) => r.map((v, i) => cell(v, { wrap: true, bold: i === 0 }))),
    [],
    line(['Rules for the list'], { bold: true, size: 12 }),
    ...RULE_NOTES.map((n) => line([n])),
    [],
    line(['Colors'], { bold: true, size: 12 }),
    [cell('Yellow', { fill: YELLOW }), cell('Missing or doubtful. HR has to fill or confirm it.')],
    [cell('Blue', { fill: BLUE }), cell('Spelling changed from the portal to fit the fixed lists.')],
  ];
}

interface Tab { title: string; widths: number[]; rowHeight?: number; frozenRows: number; frozenCols?: number; hideGrid?: boolean; hidden?: boolean; filter?: boolean; once?: boolean }
const PERSON_WIDTHS = [75, 173, 285, 257, 138, 82, 173, 152, 103, 89, 100, 131];
export const TABS: Tab[] = [
  { title: 'Team view', widths: [100, 210, 290, 100, 190, 130, 130, 160], rowHeight: 30, frozenRows: 1, frozenCols: 2, hideGrid: true },
  { title: 'Employees', widths: PERSON_WIDTHS, frozenRows: 1, frozenCols: 2, hideGrid: true, hidden: true, filter: true },
  { title: 'Left', widths: PERSON_WIDTHS, frozenRows: 1, frozenCols: 2, hideGrid: true, hidden: true },
  { title: 'Changes', widths: [103, 75, 173, 145, 229, 243, 145], frozenRows: 1, hideGrid: true, hidden: true },
  { title: 'Rules', widths: [159, 369, 439], frozenRows: 0, hideGrid: true, hidden: true, once: true },
  { title: 'To fix', widths: [47, 355, 439, 173, 425], frozenRows: 1, hideGrid: true, hidden: true },
  { title: 'Lists', widths: [173], frozenRows: 0, hidden: true },
];

/** One batchUpdate (all or nothing) that creates missing tabs and rewrites the rest. */
export function workbookRequests(
  data: WorkbookData,
  existing: { title: string; sheetId: number; rowCount: number }[],
): object[] {
  const content: Record<string, object[][]> = {
    'Team view': teamView(data.employees),
    Employees: [header(EMPLOYEE_HEADERS), ...data.employees.map(personLine)],
    Left: [
      header(EMPLOYEE_HEADERS), ...data.left.map(personLine), [],
      note('People move here after their last working day, or when they are removed from the HR Portal. For someone removed, type the last working day here.'),
    ],
    Changes: [
      header(['Date', 'Emp ID', 'Name', 'What changed', 'Old', 'New', 'Changed by']),
      ...data.changes.map((r) => Array.from({ length: 7 }, (_, i) => cell(r[i] ?? '', { date: typeof r[i] === 'number' }))), [],
      note('One line for each move, new designation or corrected date. The person keeps one row on Employees, and the old value stays here.'),
    ],
    Rules: rulesTab(),
    'To fix': [
      header(['No.', 'What to fix', 'Who', 'Owner', 'How it was found']),
      ...data.toFix.map((r) => r.map((v, i) => cell(v, { wrap: true, bold: i === 1, align: 'LEFT' }))),
    ],
    Lists: [line(['Department'], { bold: true }), ...TEAMS.map((t) => line([t]))],
  };

  const taken = new Set(existing.map((s) => s.sheetId));
  let nextId = 1001;
  const create: object[] = [], fill: object[] = [];
  TABS.forEach((tab, index) => {
    const rows = content[tab.title];
    const found = existing.find((s) => s.title === tab.title);
    if (found && tab.once) return;
    let sheetId = found?.sheetId;
    let rowCount = found?.rowCount ?? 0;
    if (sheetId === undefined) {
      while (taken.has(nextId)) nextId++;
      sheetId = nextId;
      taken.add(sheetId);
      rowCount = Math.max(rows.length + 50, 200);
      create.push({
        addSheet: {
          properties: {
            sheetId, title: tab.title, index, hidden: !!tab.hidden,
            gridProperties: { rowCount, columnCount: tab.widths.length, frozenRowCount: tab.frozenRows, frozenColumnCount: tab.frozenCols ?? 0, hideGridlines: !!tab.hideGrid },
          },
        },
      });
      tab.widths.forEach((pixelSize, i) => create.push({
        updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: i, endIndex: i + 1 }, properties: { pixelSize }, fields: 'pixelSize' },
      }));
      if (tab.rowHeight) create.push({
        updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: 0 }, properties: { pixelSize: tab.rowHeight }, fields: 'pixelSize' },
      });
      // No end row, so the filter keeps covering the list as it grows. Set once: people's own filters stay.
      if (tab.filter) create.push({ setBasicFilter: { filter: { range: { sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: tab.widths.length } } } });
    } else if (rowCount < rows.length) {
      create.push({ appendDimension: { sheetId, dimension: 'ROWS', length: rows.length + 50 - rowCount } });
      rowCount = rows.length + 50;
    }
    // Cells in the range that `rows` doesn't reach are cleared.
    fill.push({
      updateCells: {
        range: { sheetId, startRowIndex: 0, endRowIndex: rowCount, startColumnIndex: 0, endColumnIndex: tab.widths.length },
        rows: rows.map((values) => ({ values })),
        fields: 'userEnteredValue,userEnteredFormat,dataValidation',
      },
    });
    if (tab.title === 'To fix' || tab.title === 'Rules') {
      fill.push({ autoResizeDimensions: { dimensions: { sheetId, dimension: 'ROWS', startIndex: 1, endIndex: rows.length } } });
    }
  });
  return [...create, ...fill];
}

/**
 * Requests that bring Sheet1 up to date: Emp ID, Name, Email, Phone, Designation,
 * Department, Company, Charter, Payroll Run Company, Joining Date (YYYY-MM-DD), as
 * typed in the portal. Only values that differ are written, so its formatting and row
 * order stay; new people go at the bottom. A company, charter or payroll company the
 * portal doesn't have keeps what's in the cell. Rows of people removed from the portal
 * are deleted; rows without an Emp ID or email were typed by hand and are left alone.
 */
export function rosterRequests(
  people: WorkbookEmployee[],
  rows: Cell[][],
  sheet: { sheetId: number; rowCount: number },
): object[] {
  const at = new Map<WorkbookEmployee, number>();
  const claimed = new Set<number>();
  const claim = (p: WorkbookEmployee, match: (r: Cell[]) => boolean) => {
    if (at.has(p)) return;
    const i = rows.findIndex((r, n) => !claimed.has(n) && match(r));
    if (i >= 0) { at.set(p, i); claimed.add(i); }
  };
  for (const p of people) claim(p, (r) => !!text(r[0]) && [p.employeeCode, p.employeeId].includes(text(r[0])));
  for (const p of people) claim(p, (r) => !!text(r[2]) && lower(r[2]) === p.email.toLowerCase());

  const { sheetId } = sheet;
  const write = (row: number, col: number, values: string[]) => ({
    updateCells: {
      start: { sheetId, rowIndex: row, columnIndex: col },
      rows: [{ values: values.map((v) => (v ? { userEnteredValue: { stringValue: v } } : {})) }],
      fields: 'userEnteredValue',
    },
  });
  const updates: object[] = [];
  const added: string[][] = [];
  const byJoining = [...people].sort((a, b) => (a.joiningDate ?? '9999').localeCompare(b.joiningDate ?? '9999') || a.displayName.localeCompare(b.displayName));
  for (const p of byJoining) {
    const i = at.get(p);
    const was = i === undefined ? [] : rows[i];
    const cells = [
      p.employeeCode ?? p.employeeId, p.displayName, p.email, p.phone ?? '', p.designation, p.department,
      p.company ?? text(was[6]), p.charter ?? text(was[7]), p.payrollCompany ?? text(was[8]), p.joiningDate ?? '',
    ];
    if (i === undefined) added.push(cells);
    else cells.forEach((v, c) => { if (v !== String(was[c] ?? '')) updates.push(write(i + 1, c, [v])); });
  }
  const end = rows.length + 1 + added.length;
  if (end > sheet.rowCount) updates.push({ appendDimension: { sheetId, dimension: 'ROWS', length: end + 50 - sheet.rowCount } });
  added.forEach((cells, n) => updates.push(write(rows.length + 1 + n, 0, cells)));
  // Bottom up, so a deletion doesn't shift the ones still to come.
  for (let i = rows.length - 1; i >= 0; i--) {
    if (claimed.has(i) || !text(rows[i][0]) || !text(rows[i][2])) continue;
    updates.push({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: i + 1, endIndex: i + 2 } } });
  }
  return updates;
}
