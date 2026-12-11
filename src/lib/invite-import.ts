export const invitationLimit = 50;

const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const emailHeaders = new Set(['email', 'emailaddress', 'emailai', 'elpastas', 'elpastoadresas', 'pastas']);

function parseCsv(input: string, separator: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (character === '"' && quoted && input[index + 1] === '"') {
      cell += '"';
      index++;
    } else if (character === '"' && (quoted || !cell.trim())) {
      quoted = !quoted;
    } else if (quoted) {
      cell += character;
    } else if (character === separator) {
      row.push(cell.trim());
      cell = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && input[index + 1] === '\n') index++;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error('CSV faile neuždarytos kabutės. Patikrinkite failą.');
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function csvEmails(source: string) {
  const tables = [',', ';', '\t'].map((separator) => parseCsv(source, separator));
  const normalizedHeader = (value: string) => value.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
  for (const [header, ...records] of tables) {
    const column = header?.findIndex((value) => emailHeaders.has(normalizedHeader(value))) ?? -1;
    if (column !== -1) return records.map((record) => record[column] || 'Trūksta el. pašto');
  }
  if (tables.every((rows) => rows.every((row) => row.length === 1))) {
    return tables[0].map(([value]) => value);
  }
  throw new Error('CSV antraštėje stulpelį su adresais pavadinkite „email“ arba „El. paštas“.');
}

export function reviewInvitations(input: string, csv: boolean) {
  const source = input.replace(/^\uFEFF/, '').trim();
  const candidates = csv ? csvEmails(source) : source.split(/[\s,;]+/).filter(Boolean);
  const valid = new Set<string>();
  const duplicates = new Set<string>();
  const invalid = new Set<string>();
  for (const candidate of candidates) {
    const value = candidate.trim().toLowerCase();
    const local = value.split('@')[0];
    if (value.length > 254 || local.length > 64 || local.startsWith('.') || local.endsWith('.')
      || local.includes('..') || !emailPattern.test(value)) invalid.add(candidate);
    else if (valid.has(value)) duplicates.add(value);
    else valid.add(value);
  }
  return { valid: [...valid], duplicates: [...duplicates], invalid: [...invalid] };
}
