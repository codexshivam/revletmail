import assert from 'node:assert/strict';
import test from 'node:test';
import {
  tokenizeSearchQuery,
  stripQuotes,
  extractSearchHighlightTerms,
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
    extractSearchHighlightTerms('from:alice@example.com in:inbox "quarterly report" a'),
    ['quarterly report'],
  );
});
