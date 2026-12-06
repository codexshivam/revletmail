import React from 'react';

export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading RevletMail" className="h-screen w-full flex items-center justify-center bg-white px-6 select-none">
      <div className="inline-flex items-center gap-3 motion-safe:animate-pulse">
        <img
          src="/brand/revletmail-mark.svg"
          alt=""
          className="h-9 w-9 shrink-0 select-none"
        />
        <span className="font-headline text-2xl font-bold tracking-tight text-zinc-950">
          Revlet<span className="font-medium text-zinc-500">Mail</span>
        </span>
      </div>
    </div>
  );
}
