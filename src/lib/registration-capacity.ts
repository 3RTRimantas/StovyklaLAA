export function parseParticipantLimit(value: string) {
  const text = value.trim();
  if (!text) return null;
  const limit = Number(text);
  if (!/^\d+$/.test(text) || limit < 1 || limit > 2147483647) {
    throw new Error('Dalyvių limitui įveskite teigiamą sveikąjį skaičių.');
  }
  return limit;
}
