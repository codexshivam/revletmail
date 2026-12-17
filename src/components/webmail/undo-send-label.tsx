'use client';

import { useEffect, useState } from 'react';

export function UndoSendLabel({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(Date.now);
  const seconds = Math.ceil((deadline - now) / 1000);

  useEffect(() => {
    if (seconds <= 0) return;
    const nextTick = deadline - (seconds - 1) * 1000;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(1, nextTick - Date.now()));
    return () => window.clearTimeout(timer);
  }, [deadline, seconds, now]);

  if (seconds <= 0) return null;
  return <span className="whitespace-nowrap tabular-nums">Undo ({seconds} {seconds === 1 ? 'Second' : 'Seconds'})</span>;
}
