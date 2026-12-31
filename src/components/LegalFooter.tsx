import { legalStaticHref } from '../lib/legal';

export function LegalFooter() {
  return (
    <footer className="legal-footer" data-testid="legal-footer">
      <a href={legalStaticHref('privacy')} target="_blank" rel="noopener noreferrer">Privacy Policy</a>
      <span aria-hidden>·</span>
      <a href={legalStaticHref('terms')} target="_blank" rel="noopener noreferrer">Terms of Service</a>
    </footer>
  );
}
