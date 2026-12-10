import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeEmailHtml } from '../src/lib/html-sanitizer';

test('sanitizeEmailHtml escapes all HTML tags in SSR/Node fail-closed mode', () => {
  const dirty = '<p>Hello</p><script>alert(1)</script><a href="javascript:alert(2)">Click</a>';
  const clean = sanitizeEmailHtml(dirty);
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('<a '));
  assert.ok(clean.includes('&lt;script&gt;'));
  assert.ok(clean.includes('Hello'));
});

test('sanitizeEmailHtml escapes event handlers and iframe tags in SSR/Node fail-closed mode', () => {
  const dirty = '<img src="https://example.com/a.png" onerror="alert(1)"><iframe src="https://evil.test"></iframe>';
  const clean = sanitizeEmailHtml(dirty);
  assert.ok(!clean.toLowerCase().includes('<img'));
  assert.ok(!clean.toLowerCase().includes('<iframe'));
  assert.ok(clean.includes('&lt;iframe'));
});
