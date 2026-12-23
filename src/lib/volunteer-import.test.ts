import { describe, expect, it } from 'vitest';
import { parseVolunteerCsv, parseVolunteerRows } from './volunteer-import';

describe('volunteer roster parsing', () => {
  it('normalizes email addresses, accepts split name columns, and reports duplicate rows', () => {
    const result = parseVolunteerRows([
      ['First Name', 'Last Name', 'Email'],
      ['Jamie', 'Rivera', 'JAMIE@example.org'],
      ['Jamie', 'R.', 'jamie@example.org']
    ]);

    expect(result.volunteers).toEqual([{ row: 2, name: 'Jamie Rivera', email: 'jamie@example.org' }]);
    expect(result.issues).toEqual([{ row: 3, message: 'This email appears more than once in the file.' }]);
  });

  it('supports quoted commas and newlines in CSV cells', () => {
    const result = parseVolunteerCsv('Name,Email\r\n"Rivera,\r\n Jamie",jamie@example.org\r\n');

    expect(result.volunteers[0].name).toBe('Rivera,\r\n Jamie');
  });

  it('rejects files without the required columns and caps each batch', () => {
    expect(parseVolunteerRows([['Email'], ['jamie@example.org']]).issues[0].message)
      .toContain('either a Name column');

    const rows: string[][] = [['Name', 'Email']];
    for (let index = 0; index < 251; index += 1) {
      rows.push([`Volunteer ${index}`, `volunteer${index}@example.org`]);
    }
    expect(parseVolunteerRows(rows).issues[0].message).toContain('maximum of 250');
  });
});
