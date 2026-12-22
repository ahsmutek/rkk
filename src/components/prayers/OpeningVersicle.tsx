import { V, R } from './index';
import { useTemporalState } from 'time';

export const OpeningVersicle = () => {
  const temporal = useTemporalState();
  if (!temporal) return null;

  const { season } = temporal;
  const displayAlleluia = season !== 'lent' && season !== 'pascha';

  return (
    <>
      <V>† Boże, wejrzyj ku wspomożeniu memu.</V>
      <R>{`Panie, pośpiesz ku ratunkowi memu.
        Chwała Ojcu i Synowi, i Duchowi Świętemu.
        Jak była na początku, teraz i zawsze,
        i na wieki wieków. Amen. ${displayAlleluia ? 'Alleluja.' : ''}`}</R>
    </>
  );
};
