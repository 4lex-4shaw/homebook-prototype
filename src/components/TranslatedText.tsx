import { useEffect, useState } from 'react';
import { needsTranslation, translateLocal, type TranslateResult } from '../lib/translate';

export function TranslatedText({
  text,
  from = 'en',
  to,
  as: Tag = 'p',
}: {
  text: string;
  from?: string;
  to: string;
  as?: 'p' | 'span' | 'strong' | 'h2' | 'h3';
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [result, setResult] = useState<TranslateResult>(() => translateLocal({ text, from, to }));
  useEffect(() => {
    setResult(translateLocal({ text, from, to }));
    setShowOriginal(false);
  }, [text, from, to]);
  const translated = needsTranslation(from, to) && result.translated !== text;
  const shown = translated && !showOriginal ? result.translated : text;
  return (
    <span className="translated-block">
      <Tag style={{ margin: 0 }}>{shown}</Tag>
      {translated ? (
        <button
          type="button"
          className="chip-button translate-pill"
          data-testid="translate-toggle"
          onClick={() => setShowOriginal((value) => !value)}
        >
          {showOriginal ? 'Show translation' : 'Show original'}
        </button>
      ) : null}
    </span>
  );
}
