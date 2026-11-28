export const MAIL_PAGE_SIZES = [15, 25, 50, 100] as const;
export const DEFAULT_MAIL_PAGE_SIZE = 100;

export function normalizeMailPageSize(value: unknown): number {
  return MAIL_PAGE_SIZES.find((size) => size === value) ?? DEFAULT_MAIL_PAGE_SIZE;
}

export function readMailPageCursor(
  page: { emails: unknown[]; nextPosition?: number; total?: number; totalIsExact?: boolean; hasMore?: boolean },
  position: number
) {
  const nextPosition = typeof page.nextPosition === 'number' && page.nextPosition >= position
    ? page.nextPosition
    : position + page.emails.length;
  return {
    nextPosition,
    total: page.totalIsExact && typeof page.total === 'number' ? page.total : 0,
    hasMore: Boolean(page.hasMore && nextPosition > position),
  };
}
