import React from 'react';

export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading RevletMail" className="h-screen w-full flex flex-col items-center justify-center gap-4 bg-white px-6 select-none">
      <img
        src="/logo-4k.png"
        alt="RevletMail"
        className="h-20 sm:h-24 w-auto max-w-[82vw] object-contain select-none motion-safe:animate-pulse"
      />
      <div className="h-1 w-28 overflow-hidden rounded-full bg-zinc-100">
        <div className="h-full w-1/2 rounded-full bg-zinc-900 motion-safe:animate-pulse" />
      </div>
    </div>
  );
}
