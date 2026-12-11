import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement, type MouseEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { toast, useToast } from '../src/hooks/use-toast';
import { offerUndoSend } from '../src/lib/undo-send';

test('undo survives unrelated notices and expires at the configured deadline', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { setTimeout, addEventListener() {}, removeEventListener() {} },
  });
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const pending = new Set<() => void>();
  let sends = 0;
  let undos = 0;
  const offer = (seconds: number) => offerUndoSend({
    seconds, pending, send: () => sends++, undo: () => undos++,
  });
  const openNotices = () => {
    let notices: ReturnType<typeof useToast>['toasts'] = [];
    function Probe() {
      notices = useToast().toasts;
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    return notices.filter(notice => notice.open);
  };

  offer(20);
  toast({ title: 'Unrelated update' });
  const sendNotice = openNotices().find(notice => notice.title === 'Message Sent');
  assert.ok(sendNotice?.action?.props.onClick);
  sendNotice.action.props.onClick({} as MouseEvent<HTMLButtonElement>);
  t.mock.timers.tick(20_000);
  assert.equal(undos, 1);
  assert.equal(sends, 0);
  assert.equal(pending.size, 0);

  offer(30);
  t.mock.timers.tick(29_999);
  assert.equal(sends, 0);
  assert.ok(openNotices().some(notice => notice.title === 'Message Sent'));
  t.mock.timers.tick(1);
  assert.equal(sends, 1);
  assert.ok(openNotices().every(notice => notice.title !== 'Message Sent'));

  offer(5);
  for (const cancel of pending) cancel();
  t.mock.timers.tick(5_000);
  assert.equal(sends, 1);

  offer(0);
  assert.equal(sends, 2);
  assert.equal(pending.size, 0);
});
