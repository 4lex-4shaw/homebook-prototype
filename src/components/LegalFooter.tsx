import { Link } from 'react-router-dom';

export function LegalFooter() {
  return (
    <footer className="legal-footer" data-testid="legal-footer">
      <Link to="/privacy">Privacy Policy</Link>
      <span aria-hidden>·</span>
      <Link to="/terms">Terms of Service</Link>
    </footer>
  );
}
