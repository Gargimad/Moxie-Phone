import { readSheet } from 'read-excel-file/browser';

export type ImportedVolunteer = { row: number; name: string; email: string };
export type VolunteerImportIssue = { row: number; message: string };
export type ParsedVolunteerImport = {
  volunteers: ImportedVolunteer[];
  issues: VolunteerImportIssue[];
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    if (quoted) {
      if (character === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === ',') {
      row.push(cell);
      cell = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && input[index + 1] === '\n') index += 1;
      row.push(cell);
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error('The CSV file has an unclosed quoted field.');
  row.push(cell);
  if (row.some(value => value.trim())) rows.push(row);
  return rows;
}

export function parseVolunteerCsv(text: string): ParsedVolunteerImport {
  return parseVolunteerRows(parseCsv(text));
}

function cellText(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

export function parseVolunteerRows(rows: unknown[][]): ParsedVolunteerImport {
  const header = (rows[0] || []).map(value =>
    cellText(value).toLowerCase().replace(/[\s-]+/g, '_')
  );
  const emailIndex = header.indexOf('email');
  const nameIndex = ['name', 'full_name'].map(key => header.indexOf(key)).find(index => index >= 0);
  const firstNameIndex = header.indexOf('first_name');
  const lastNameIndex = header.indexOf('last_name');
  const hasNameFields = nameIndex !== undefined ||
    (firstNameIndex >= 0 && lastNameIndex >= 0);

  if (emailIndex < 0 || !hasNameFields) {
    return {
      volunteers: [],
      issues: [{ row: 1, message: 'Include an Email column and either a Name column or First Name and Last Name columns.' }]
    };
  }

  const volunteers: ImportedVolunteer[] = [];
  const issues: VolunteerImportIssue[] = [];
  const seenEmails = new Set<string>();
  for (let index = 1; index < rows.length; index += 1) {
    const values = rows[index] || [];
    if (!values.some(value => cellText(value))) continue;
    const row = index + 1;
    const email = cellText(values[emailIndex]).toLowerCase();
    const name = nameIndex !== undefined
      ? cellText(values[nameIndex])
      : [cellText(values[firstNameIndex]), cellText(values[lastNameIndex])].filter(Boolean).join(' ');
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      issues.push({ row, message: 'Enter a valid email address.' });
    } else if (!name || name.length > 150) {
      issues.push({ row, message: 'Enter a name between 1 and 150 characters.' });
    } else if (seenEmails.has(email)) {
      issues.push({ row, message: 'This email appears more than once in the file.' });
    } else {
      seenEmails.add(email);
      volunteers.push({ row, name, email });
    }
  }
  if (volunteers.length > 250) {
    return {
      volunteers: [],
      issues: [{ row: 0, message: 'Upload a maximum of 250 volunteers at a time.' }]
    };
  }
  if (volunteers.length === 0 && issues.length === 0) {
    issues.push({ row: 0, message: 'The file does not contain any volunteer rows.' });
  }
  return { volunteers, issues };
}

export async function readVolunteerImport(file: File): Promise<ParsedVolunteerImport> {
  if (file.size > 5 * 1024 * 1024) throw new Error('Choose a file smaller than 5 MB.');
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'csv') return parseVolunteerCsv(await file.text());
  if (extension === 'xlsx') {
    const rows = await readSheet(file);
    return parseVolunteerRows(rows);
  }
  throw new Error('Choose a .csv or .xlsx file.');
}

export function volunteerCsvTemplate(): string {
  return 'Name,Email\r\nJamie Rivera,jamie@example.org\r\n';
}
