import React from 'react';

export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading Revlet Mail" className="h-screen w-full flex items-center justify-center bg-white px-6 select-none">
      <div className="inline-flex items-center gap-3.5 sm:gap-4 motion-safe:animate-pulse">
        <img
          src="/brand/revletmail-mark.svg"
          alt=""
          width={56}
          height={56}
          className="h-14 w-14 sm:h-16 sm:w-16 shrink-0 select-none"
        />
        <span className="font-headline text-4xl sm:text-5xl font-bold tracking-tight text-zinc-950">
          Revlet <span className="font-medium text-zinc-500">Mail</span>
        </span>
      </div>
    </div>
  );
}
