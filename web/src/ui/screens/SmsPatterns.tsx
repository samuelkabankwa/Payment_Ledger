// Teaching the app new MoMo message formats (mostly used on the PC).
// Reuses the existing training dialog until it gets its own redesign.

import { TrainSmsModal } from '../../components/TrainSmsModal';
import { BarHeader, Screen, useToast } from '../kit';
import { useNav } from '../nav';
import { changed } from '../store';

export function SmsPatterns() {
  const nav = useNav();
  const toast = useToast();
  return (
    <Screen header={<BarHeader title="SMS patterns" icon="back" label="Back" />}>
      <TrainSmsModal
        isOpen
        onClose={nav.back}
        onPatternSaved={changed}
        onShowToast={(type, message) => toast(message, { error: type === 'error' })}
      />
    </Screen>
  );
}
