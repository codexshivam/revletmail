import React from 'react';

export default function Loading() {
  return (
    <div className="h-screen w-full flex items-center justify-center bg-white px-6 select-none">
      <img
        src="/logo-4k.png"
        alt="RevletMail"
        className="h-20 sm:h-24 w-auto max-w-[82vw] object-contain select-none"
      />
    </div>
  );
}
