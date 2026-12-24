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

test('search maps sender, subject and body to separate JMAP filters', () => {
  const result = parseMailSearch('from:alice@example.com subject:"quarterly report" body:budget', new Map(), 'me@example.com');
  assert.ok(!('error' in result));
  assert.deepEqual(result.conditions, [
    { from: 'alice@example.com' },
    { subject: 'quarterly report' },
    { body: 'budget' },
  ]);
});

test('plain search uses the JMAP full-text filter', () => {
  const result = parseMailSearch('budget', new Map(), 'me@example.com');
  assert.ok(!('error' in result));
  assert.deepEqual(result.conditions, [{ text: 'budget' }]);
});

test('incomplete field searches report an error', () => {
  for (const query of ['from:', 'subject:', 'body:""']) {
    assert.ok('error' in parseMailSearch(query, new Map(), 'me@example.com'));
  }
});

test('folder scopes and negated fields retain their filters', () => {
  const result = parseMailSearch('in:archive -from:alice', new Map([['archive', { inMailbox: 'archive-id' }]]), 'me@example.com');
  assert.ok(!('error' in result));
  assert.equal(result.scope, 'archive');
  assert.deepEqual(result.conditions, [
    { inMailbox: 'archive-id' },
    { operator: 'NOT', conditions: [{ from: 'alice' }] },
  ]);
});
