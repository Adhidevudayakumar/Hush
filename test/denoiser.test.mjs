import { test } from 'node:test';
import assert from 'node:assert';
import { execSync } from 'node:child_process';

// compile just the denoiser for testing
execSync('npx tsc src/core/TextDenoiser.ts src/types.ts --outDir test/build --module commonjs --target es2020 --esModuleInterop --skipLibCheck', { cwd: process.cwd() });
const { TextDenoiser } = await import('./build/core/TextDenoiser.js');

const seg = (text, confidence, isFinal = true) => ({ text, confidence, isFinal, timestampMs: Date.now() });

test('removes filler words', () => {
  const d = new TextDenoiser();
  const r = d.process(seg('um so I was uh thinking about the project', 0.9));
  assert.strictEqual(r.text, 'So I was thinking about the project');
  assert.deepStrictEqual(r.removed, ['um', 'uh']);
});

test('cancels low-confidence noise segment entirely', () => {
  const d = new TextDenoiser();
  const r = d.process(seg('shh', 0.12)); // STT hallucination from background hiss
  assert.strictEqual(r.text, '');
  assert.ok(r.removed.length > 0);
});

test('collapses stutter repeats', () => {
  const d = new TextDenoiser();
  const r = d.process(seg('the the the meeting is is at noon', 0.85));
  assert.strictEqual(r.text, 'The meeting is at noon');
});

test('drops vowel-less junk tokens (noise artifacts)', () => {
  const d = new TextDenoiser();
  const r = d.process(seg('send the krrp report tomorrow', 0.8));
  assert.strictEqual(r.text, 'Send the report tomorrow');
  assert.deepStrictEqual(r.removed, ['krrp']);
});

test('keeps clean high-confidence speech intact', () => {
  const d = new TextDenoiser();
  const r = d.process(seg('schedule a call with the design team on Friday', 0.95));
  assert.strictEqual(r.text, 'Schedule a call with the design team on Friday');
  assert.deepStrictEqual(r.removed, []);
});

test('custom fillers and disabled options respected', () => {
  const d = new TextDenoiser({ customFillers: ['basically'], collapseRepeats: false });
  const r = d.process(seg('basically we we need more time', 0.9));
  assert.strictEqual(r.text, 'We we need more time');
});

test('tidy fixes punctuation spacing and capitalisation', () => {
  const d = new TextDenoiser();
  const r = d.process(seg('um okay , let us start', 0.9));
  assert.strictEqual(r.text, 'Okay, let us start');
});

test('handles missing confidence (engine does not report it)', () => {
  const d = new TextDenoiser();
  const r = d.process(seg('hello world', undefined));
  assert.strictEqual(r.text, 'Hello world');
});
