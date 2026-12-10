import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <div className="w-full overflow-x-auto rounded-control border border-border">
      <table {...props} className={cn('w-full border-collapse text-left text-sm [&_td]:px-4 [&_td]:py-2 [&_th]:px-4 [&_th]:py-2 [&_thead]:bg-muted [&_tbody_tr]:border-t [&_tbody_tr]:border-border', className)} />
    </div>
  );
}
