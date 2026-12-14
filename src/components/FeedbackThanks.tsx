import { useEffect, useState } from 'react';
import { markThanked, thanksDue, type ShippedTicket } from '../lib/feedbackThanks';

export function FeedbackThanks() {
  const [due, setDue] = useState<ShippedTicket[]>([]);

  useEffect(() => {
    let live = true;
    void thanksDue(import.meta.env.BASE_URL)
      .then((items) => {
        if (live && items.length) setDue(items);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!due.length) return null;
  return (
    <div className="thanks-banner" role="status">
      <p>Thanks for your feedback. The change you asked for is in the app.</p>
      <button
        type="button"
        className="thanks-ok"
        onClick={() => {
          markThanked(due.map((item) => item.id));
          setDue([]);
        }}
      >
        OK
      </button>
    </div>
  );
}
