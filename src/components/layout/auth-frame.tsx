import React from "react";

interface AuthFrameProps {
  children: React.ReactNode;
  className?: string;
}

export function AuthFrame({ children, className }: AuthFrameProps) {
  return (
    <div className="min-h-screen bg-background flex flex-col justify-between selection:bg-secondary">
      {/* Top Header */}
      <header className="w-full bg-card border-b border-border px-4 sm:px-8 lg:px-12 h-workspace-header flex items-center justify-between shrink-0">
        <a
          href="https://revlet.me/mail/"
          aria-label="RevletMail by Revlet Platform"
          className="flex items-center gap-2 hover:opacity-85 transition-opacity"
        >
          <img src="/brand/revletmail-mark.svg" alt="RevletMail" className="w-6 h-6 shrink-0 dark:invert" />
          <span className="font-bold text-base tracking-tight text-foreground">
            Revlet<span className="font-medium text-muted-foreground">Mail</span>
          </span>
        </a>
      </header>

      {/* Main Content Area */}
      <main
        className={`flex-1 flex items-center justify-center p-4 sm:p-6 md:p-8 ${className || ""}`}
      >
        {children}
      </main>

      {/* Bottom Footer */}
      <footer className="w-full bg-card border-t border-border px-4 sm:px-8 lg:px-12 py-4 flex items-center justify-center text-xs text-muted-foreground shrink-0">
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <a
            href="https://revlet.me/security/whitepaper/"
            className="hover:text-foreground transition-colors"
          >
            Security Whitepaper
          </a>
          <span className="text-border select-none">/</span>
          <a
            href="https://revlet.me/privacy/"
            className="hover:text-foreground transition-colors"
          >
            Privacy Policy
          </a>
          <span className="text-border select-none">/</span>
          <a
            href="https://revlet.me/terms/"
            className="hover:text-foreground transition-colors"
          >
            Terms of Service
          </a>
        </div>
      </footer>
    </div>
  );
}
