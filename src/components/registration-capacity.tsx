import { CampField, CampMessage } from '@/components/camp-form';

export function CapacityField({ value, onChange, editable }: {
  value: string;
  onChange: (value: string) => void;
  editable: boolean;
}) {
  return (
    <>
      <CampField label="Maksimalus dalyvių skaičius" value={value} onChangeText={onChange}
        inputMode="numeric" placeholder="Neribota" editable={editable} maxLength={10} />
      <CampMessage>Skaičiuojami suaugusieji ir vaikai. Jei vietų neribojate, lauką palikite tuščią.</CampMessage>
    </>
  );
}

export function parseParticipantLimit(value: string) {
  const text = value.trim();
  if (!text) return null;
  const limit = Number(text);
  if (!/^\d+$/.test(text) || limit < 1 || limit > 2147483647) {
    throw new Error('Dalyvių limitui įveskite teigiamą sveikąjį skaičių.');
  }
  return limit;
}

export function availablePlacesLabel(available: number | null, booked: number) {
  if (available === null) return 'Vietų skaičius neribotas';
  const free = Math.max(0, available - booked);
  return free === 0 ? 'Laisvų vietų nėra' : `Laisvų vietų: ${free}`;
}
