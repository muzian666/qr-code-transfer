/**
 * Short synthesised tones, so no audio file has to be shipped. The context is
 * created on first use, which the browser only allows after a user gesture.
 */

let context = null;
let enabled = true;

export function setSoundEnabled(on) {
  enabled = on;
}

function note(ctx, frequency, start, duration, peak) {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = 'sine';
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

/** kind: 'success' (a rising two-note chime) or 'error' (a low buzz). */
export function playTone(kind) {
  if (!enabled) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!context) context = new AudioContextClass();
    if (context.state === 'suspended') context.resume().catch(() => {});
    const now = context.currentTime + 0.01;
    if (kind === 'success') {
      note(context, 659.25, now, 0.16, 0.07);
      note(context, 987.77, now + 0.13, 0.22, 0.07);
    } else if (kind === 'error') {
      note(context, 196, now, 0.28, 0.08);
      note(context, 185, now + 0.09, 0.28, 0.06);
    }
  } catch {
    // Audio is a convenience; never let it break anything.
  }
}
