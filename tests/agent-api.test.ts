import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractVerificationCodes,
  hashAgentKey,
  isValidAgentKeyFormat,
} from '../src/lib/agent/access';

test('isValidAgentKeyFormat validates rv_ag_ bearer key shape', () => {
  assert.equal(isValidAgentKeyFormat('rv_ag_' + 'x'.repeat(43)), true);
  assert.equal(isValidAgentKeyFormat('rv_mcp_' + 'x'.repeat(43)), false);
  assert.equal(isValidAgentKeyFormat('rv_ag_short'), false);
});

test('hashAgentKey produces deterministic 64-char sha256 hex', () => {
  const h1 = hashAgentKey('rv_ag_' + 'a'.repeat(43));
  const h2 = hashAgentKey('rv_ag_' + 'a'.repeat(43));
  assert.equal(h1, h2);
  assert.match(h1, /^[a-f0-9]{64}$/);
});

test('extractVerificationCodes extracts OTP codes and magic links while ignoring unsubscribe links', () => {
  const out = extractVerificationCodes(
    'One-time OTP: 482910\nSign in here: https://example.com/auth/magic?t=xyz\nhttps://example.com/unsubscribe'
  );
  assert.deepEqual(out.codes, ['482910']);
  assert.deepEqual(out.links, ['https://example.com/auth/magic?t=xyz']);
});
