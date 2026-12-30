export function AccessLookupNotice({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <section className="card stack" data-testid="provider-access-error">
      <strong>Provider access did not load</strong>
      <p className="notice notice-bad" role="alert" style={{ margin: 0 }}>{message}</p>
      <button type="button" className="btn" onClick={onRetry}>Try again</button>
    </section>
  );
}
