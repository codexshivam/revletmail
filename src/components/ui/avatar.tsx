import { cn } from '@/lib/utils';

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials = Array.from(name.trim())[0]?.toLocaleUpperCase() || '?';
  return (
    <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground', className)}>
      {initials}
    </span>
  );
}
