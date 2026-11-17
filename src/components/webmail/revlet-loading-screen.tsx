import React from 'react';

export function RevletLoadingScreen() {
  return (
    <div
      className="h-screen w-full flex flex-col items-center justify-center bg-white px-6 select-none overflow-hidden"
      role="status"
      aria-label="Loading RevletMail"
    >
      <style>{`
        @keyframes revletLogoEnter {
          0% {
            opacity: 0;
            transform: scale(0.92) translateY(6px);
          }
          100% {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }
        @keyframes revletLogoFloat {
          0%, 100% {
            transform: translateY(0px) scale(1);
          }
          50% {
            transform: translateY(-4px) scale(1.025);
          }
        }
        @keyframes revletGlowPulse {
          0%, 100% {
            opacity: 0.25;
            transform: scale(0.95);
          }
          50% {
            opacity: 0.55;
            transform: scale(1.08);
          }
        }
        @keyframes revletProgressSlide {
          0% {
            transform: translateX(-100%);
          }
          60% {
            transform: translateX(120%);
          }
          100% {
            transform: translateX(220%);
          }
        }
        .revlet-logo-enter {
          animation: revletLogoEnter 420ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .revlet-logo-float {
          animation: revletLogoFloat 2.4s ease-in-out infinite;
        }
        .revlet-glow-pulse {
          animation: revletGlowPulse 2.4s ease-in-out infinite;
        }
        .revlet-progress-bar {
          animation: revletProgressSlide 1.45s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        }
      `}</style>

      <div className="revlet-logo-enter flex flex-col items-center gap-6">
        <div className="relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="revlet-glow-pulse absolute -inset-5 rounded-full bg-zinc-200/70 blur-xl pointer-events-none"
          />
          <img
            src="/logo-4k.png"
            alt="RevletMail"
            className="revlet-logo-float relative h-20 sm:h-24 w-auto max-w-[82vw] object-contain select-none"
          />
        </div>

        <div className="w-40 sm:w-48 h-1 rounded-full bg-zinc-200/80 overflow-hidden">
          <div className="revlet-progress-bar h-full w-1/2 rounded-full bg-zinc-950" />
        </div>
      </div>
    </div>
  );
}
