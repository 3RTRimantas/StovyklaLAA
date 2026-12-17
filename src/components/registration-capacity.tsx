import { CampField, CampMessage } from '@/components/camp-form';

export function CapacityField({ label, value, onChange, editable }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  editable: boolean;
}) {
  return (
    <>
      <CampField label={label} value={value} onChangeText={onChange}
        inputMode="numeric" placeholder="Neribota" editable={editable} maxLength={10} />
      <CampMessage>Skaičiuojami suaugusieji ir vaikai. Jei vietų neribojate, lauką palikite tuščią.</CampMessage>
    </>
  );
}

export function availablePlacesLabel(available: number | null, booked: number) {
  if (available === null) return 'Vietų skaičius neribotas';
  const free = Math.max(0, available - booked);
  return free === 0 ? 'Laisvų vietų nėra' : `Laisvų vietų: ${free}`;
}
