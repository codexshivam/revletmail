import assert from 'node:assert/strict';
import test from 'node:test';
import {
  tokenizeSearchQuery,
  stripQuotes,
  extractSearchHighlightTerms,
  parseMailSearch,
} from '../src/lib/mail-search-parser';

test('tokenizeSearchQuery handles quoted phrases and operators', () => {
  assert.deepEqual(tokenizeSearchQuery('from:alice "quarterly report" invoice'), [
    'from:alice',
    '"quarterly report"',
    'invoice',
  ]);
});

test('stripQuotes removes outer and stray quotes', () => {
  assert.equal(stripQuotes('"quarterly report"'), 'quarterly report');
  assert.equal(stripQuotes('in"voice'), 'invoice');
});

test('extractSearchHighlightTerms excludes search operators and short tokens', () => {
  assert.deepEqual(
    extractSearchHighlightTerms('from:alice@example.com body:"quarterly update" in:inbox "quarterly report" a'),
    ['quarterly report'],
  );
});

test('parseMailSearch parses body operator', () => {
  const mailboxNames = new Map<string, Record<string, unknown>>();
  const result = parseMailSearch('body:"important meeting" from:boss@revlet.me', mailboxNames, 'me@revlet.me');
  assert.equal('error' in result, false);
  if (!('error' in result)) {
    assert.deepEqual(result.conditions, [
      { body: 'important meeting' },
      { from: 'boss@revlet.me' },
    ]);
  }
});
