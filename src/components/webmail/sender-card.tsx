'use client';

import * as HoverCard from '@radix-ui/react-hover-card';
import { Avatar } from '@/components/ui/avatar';

export function SenderCard({ name, address }: { name: string; address: string }) {
  return (
    <HoverCard.Root openDelay={250}>
      <HoverCard.Trigger asChild>
        <span className="min-w-0 break-all text-xs font-medium text-muted-foreground">{address}</span>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content sideOffset={8} align="start" className="z-50 flex max-w-[min(20rem,calc(100vw-2rem))] items-start gap-2 rounded-control border border-border bg-popover p-4 text-popover-foreground shadow-lg">
          <Avatar name={name} />
          <div className="min-w-0">
            <p className="break-words text-sm font-semibold">{name}</p>
            <p className="break-all text-xs text-muted-foreground">{address}</p>
          </div>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
