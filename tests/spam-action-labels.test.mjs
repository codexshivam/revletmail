import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../src/components/webmail/webmail-client.tsx', import.meta.url),
  'utf8',
);

test('folder-only spam actions do not claim to submit a security report', () => {
  const buttons = [...source.matchAll(/<(?:button|DropdownMenuItem)\b[\s\S]*?<\/(?:button|DropdownMenuItem)>/g)]
    .map(([control]) => control);
  const moveToSpam = buttons.filter(control => /handle(?:Batch|ThreadMove)\('spam'\)/.test(control));
  assert.equal(moveToSpam.length, 3, 'desktop batch, compact batch menu, and open-thread actions');
  for (const control of moveToSpam) {
    assert.match(control, /Move to Spam/);
    assert.doesNotMatch(control, /Report spam/i);
  }
  const restoreFromSpam = buttons.find(control =>
    /handleThreadMove\('inbox'\)/.test(control) &&
    /\b(?:Report not spam|Move to Inbox)\s*<\/button>/.test(control) &&
    control.includes('border-status-pending/35'),
  );
  assert.ok(restoreFromSpam, 'spam banner shows an inbox action');
  assert.match(restoreFromSpam, /Move to Inbox/);
  assert.doesNotMatch(restoreFromSpam, /Report not spam/i);
});

test('spam and phishing reports still call the existing governance report flow', () => {
  assert.match(source, /reportMessage\('spam'\)\s*\}>Report spam/);
  assert.match(source, /reportMessage\('phishing'\)\s*\}>Report phishing/);
  assert.match(source, /action:\s*'report_'\s*\+\s*kind/);
  assert.match(source, /Sent for security review/);
});
