import React from 'react';
import { cn } from '@/lib/utils';

/** Dark checker so light or transparent artwork stays visible on the session card. */
export function SessionThumb({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-testid="studio-session-thumb"
      className={cn('studio-session-thumb overflow-hidden border border-zinc-700 bg-zinc-900', className)}
    >
      {children}
    </div>
  );
}
