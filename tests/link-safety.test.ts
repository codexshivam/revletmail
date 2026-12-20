import assert from 'node:assert/strict';
import test from 'node:test';
import { linkWarning } from '../src/lib/link-safety';

test('show only the destination host for misleading or obscured links', () => {
  assert.equal(linkWarning('https://outside.test/private', 'https://internal.test'), 'outside.test');
  assert.equal(linkWarning('https://bit.ly/some-path', 'Read'), 'bit.ly');
  assert.equal(linkWarning('http://example.test', 'Open'), 'example.test');
  assert.equal(linkWarning('https://example.test', 'Open'), null);
  assert.equal(linkWarning('mailto:person@example.test', 'Mail'), null);
});
