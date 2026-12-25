import type { ReactNode } from 'react';
import { AddToHomeScreenGuide } from './AddToHomeScreenGuide';
import { InviteHomeScreenPrompt } from './InviteHomeScreenPrompt';

export function InviteJoinedSuccess({
  title,
  lede,
  demo = false,
  sessionEpoch = 0,
  continueLabel = 'Continue to Homebook',
  onContinue,
  extra,
  testId = 'invite-joined-homescreen',
}: {
  title: string;
  lede: string;
  demo?: boolean;
  sessionEpoch?: number;
  continueLabel?: string;
  onContinue: () => void;
  extra?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="onboard">
      <div className="onboard-card stack-lg" data-testid={testId}>
        <p className="kicker">Homebook</p>
        <h1 className="page-title">{title}</h1>
        <p className="lede">{lede}</p>
        <AddToHomeScreenGuide />
        <InviteHomeScreenPrompt demo={demo} sessionEpoch={sessionEpoch} />
        {extra}
        <button type="button" className="btn" data-testid="invite-joined-continue" onClick={onContinue}>
          {continueLabel}
        </button>
      </div>
    </div>
  );
}
