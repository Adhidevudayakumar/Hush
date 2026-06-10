/**
 * Example — works in React Native and React DOM identically.
 */
import React from 'react';
import { useHush } from 'hush';

export default function App() {
  const hush = useHush({ locale: 'en-US', text: { minConfidence: 0.4 } });

  return (
    <div style={{ fontFamily: 'sans-serif', maxWidth: 480, margin: '40px auto' }}>
      <h2>Hush demo</h2>

      <button onClick={() => (hush.listening ? hush.stop() : hush.start())}>
        {hush.listening ? 'Stop' : 'Start listening'}
      </button>

      {/* live mic level + gate state from the acoustic layer */}
      <div style={{ marginTop: 12 }}>
        Level: <meter min={0} max={0.3} value={hush.level} style={{ width: 200 }} />
        {hush.gated && <span> 🔇 gate closed (noise suppressed)</span>}
      </div>

      <h3>Clean transcript</h3>
      <p>{hush.transcript} <i style={{ opacity: 0.5 }}>{hush.interim}</i></p>

      {hush.lastRemoved.length > 0 && (
        <p style={{ color: '#a55' }}>
          Cancelled text: {hush.lastRemoved.join(', ')}
        </p>
      )}

      {hush.error && <p style={{ color: 'red' }}>{hush.error}</p>}
    </div>
  );
}
