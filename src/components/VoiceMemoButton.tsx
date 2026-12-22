import { useRef, useState } from 'react';
import { demoVoiceCapture, recordVoiceMemo, voiceMemoReady, type VoiceCapture } from '../lib/voiceMemo';
import { Waveform } from './Waveform';

export function VoiceMemoButton({ onReady, hint = true }: { onReady: (clip: VoiceCapture) => void; hint?: boolean }) {
  const [live, setLive] = useState(false);
  const [bars, setBars] = useState<number[]>([]);
  const [transcript, setTranscript] = useState('');
  const holding = useRef(false);

  const finish = async (hold: boolean) => {
    setLive(true);
    try {
      const clip = voiceMemoReady()
        ? await recordVoiceMemo({
            holdMs: hold ? 1400 : 1800,
            onWaveform: setBars,
            onTranscript: setTranscript,
          })
        : await demoVoiceCapture('The kitchen is done. Soap is running low.');
      onReady({ ...clip, transcript: clip.transcript || transcript || 'Voice memo' });
    } finally {
      setLive(false);
      holding.current = false;
    }
  };

  return (
    <div className="voice-hold stack">
      <button
        type="button"
        className="btn btn-soft"
        data-testid="hold-to-record"
        onPointerDown={(event) => {
          event.preventDefault();
          holding.current = true;
          void finish(true);
        }}
        onClick={() => {
          if (holding.current || live) return;
          void finish(false);
        }}
      >
        {live ? 'Recording' : 'Hold to talk'}
      </button>
      {live || bars.length ? <Waveform bars={bars} live={live} /> : null}
      {transcript ? <p className="muted" data-testid="live-transcript">{transcript}</p> : null}
      {hint ? <p className="faint" style={{ margin: 0 }}>Hold to record. Tap if you cannot hold.</p> : null}
    </div>
  );
}
