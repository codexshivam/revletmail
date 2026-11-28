/** Mail dates use the device’s calendar day, including across daylight-saving changes. */
export function localMailDay(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function mailDayLabel(value: string, now: Date) {
  const date = new Date(value);
  const day = localMailDay(date);
  if (day === null) return 'Date unavailable';
  if (day === localMailDay(now)) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (day === localMailDay(yesterday)) return 'Yesterday';
  return date.toLocaleDateString([], {
    weekday: 'short', month: 'short', day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
}
