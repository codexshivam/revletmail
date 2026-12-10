'use client';

import * as ContextMenu from '@radix-ui/react-context-menu';

export const ContextMenuRoot = ContextMenu.Root;
export const ContextMenuTrigger = ContextMenu.Trigger;

export function ContextMenuContent(props: React.ComponentProps<typeof ContextMenu.Content>) {
  return (
    <ContextMenu.Portal>
      <ContextMenu.Content {...props} className="z-[60] min-w-40 rounded-control border border-border bg-popover p-2 text-popover-foreground shadow-lg" />
    </ContextMenu.Portal>
  );
}

export function ContextMenuItem(props: React.ComponentProps<typeof ContextMenu.Item>) {
  return <ContextMenu.Item {...props} className="flex min-h-10 cursor-default items-center gap-2 rounded-control px-2 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground" />;
}
