import { Link, useParams } from 'react-router-dom';
import { VoiceFeedbackForm } from '../components/VoiceFeedbackForm';
import { PageHeader } from '../components/ui';
import { useHousehold } from '../lib/householdContext';
import { providerById } from '../data/load';

export function VoicePage() {
  const { spId } = useParams();
  const { demo } = useHousehold();
  const provider = spId ? providerById(spId) : undefined;
  return (
    <div className="stack-lg">
      <PageHeader
        kicker="Voice"
        title={provider ? `A note for ${provider.name}` : 'Voice note'}
        lede="Speak or upload. Edit the words before saving."
        back={provider ? { to: `/providers/${provider.id}`, label: provider.name } : { to: '/knowledge/new', label: 'Add a note' }}
      />
      <VoiceFeedbackForm spId={provider?.id ?? ''} heading={provider ? `Feedback for ${provider.name.split(' ')[0]}` : 'Voice note'} />
      <p className="faint">
        Written notes still live in the <Link className="tap-inline" to="/knowledge/new">house file</Link>.
        {demo ? '' : ' Clips stay on this phone. Type the note to keep the words.'}
      </p>
    </div>
  );
}
