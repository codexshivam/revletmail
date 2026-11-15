import React from 'react';

export default function Loading() {
  return (
    <div className="h-screen w-full flex items-center justify-center bg-white select-none">
      <img
        src="/logo-4k.png"
        alt="RevletMail"
        className="h-12 w-auto object-contain select-none"
      />
    </div>
  );
}
