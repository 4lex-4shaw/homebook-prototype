export function Waveform({ bars, live = false }: { bars: number[]; live?: boolean }) {
  const values = bars.length ? bars : [0.3, 0.5, 0.4, 0.7, 0.35];
  return (
    <span className={`waveform${live ? ' is-live' : ''}`} data-testid="voice-waveform" aria-hidden="true">
      {values.map((value, index) => (
        <i key={index} style={{ height: `${Math.round(8 + value * 22)}px` }} />
      ))}
    </span>
  );
}
