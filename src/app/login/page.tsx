"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Loader2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { AuthFrame } from '@/components/layout/auth-frame';
import { sanitizeUserError } from '@/lib/sanitize-error';

export default function MailLoginPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  React.useEffect(() => {
    document.title = 'Login | Revlet Mail';
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Please enter a valid organization email address.');
      return;
    }

    if (!password) {
      setErrorMessage('Please enter your mailbox password.');
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: trimmedEmail,
          password,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.ok) {
        throw new Error(
          sanitizeUserError(data.error, 'Authentication failed. Please verify your credentials.')
        );
      }

      toast({
        title: 'Signed In Successfully',
        description: `Welcome back, ${data.user?.displayName || trimmedEmail}.`,
      });

      // Force full page reload or router push to refresh context with authenticated session
      window.location.href = '/';
    } catch (err: any) {
      const safeMessage = sanitizeUserError(err, 'Unable to sign in. Please try again.');
      setErrorMessage(safeMessage);
      toast({
        variant: 'destructive',
        title: 'Sign In Failed',
        description: safeMessage,
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthFrame>
      <div className="w-full max-w-md space-y-6">
        {/* Main card */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-6 sm:p-8 shadow-[0_2px_8px_rgba(0,0,0,0.04)] space-y-6">
          <div className="space-y-1.5 text-center sm:text-left">
            <h1 className="text-xl sm:text-2xl font-headline font-semibold text-slate-900 tracking-tight">
              Sign In to Revlet Mail
            </h1>
            <p className="text-xs text-slate-500 leading-relaxed">
              Enter your organization email address and password to access your webmail inbox.
            </p>
          </div>

          {errorMessage && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200/80 flex items-start gap-2.5 text-xs text-rose-800 animate-in fade-in">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed flex-1">{errorMessage}</div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email" className="text-xs font-medium text-slate-700">
                Organization Email
              </Label>
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="user@example.org"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isLoading}
                className="h-10 text-xs border-slate-200 bg-white focus:border-slate-900 focus:ring-slate-900/10 rounded-lg transition-colors font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="password" className="text-xs font-medium text-slate-700">
                Password
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isLoading}
                  className="h-10 text-xs border-slate-200 bg-white pr-10 focus:border-slate-900 focus:ring-slate-900/10 rounded-lg transition-colors font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors focus:outline-none"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium h-10 px-4 rounded-lg text-xs transition-colors shadow-xs"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Signing In...
                </>
              ) : (
                'Sign In'
              )}
            </Button>
          </form>

          {/* Institutional note & Support link */}
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <p className="text-[11px] text-slate-500 leading-relaxed text-center sm:text-left">
              Mail accounts are provisioned and managed by organization administrators in the{' '}
              <a
                href="https://app.revlet.me/services/email"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-slate-900 underline underline-offset-2 hover:text-slate-700"
              >
                Revlet Admin Center
              </a>
              . Contact your workspace administrator if you need your password reset.
            </p>
            <p className="text-[11px] text-slate-500 text-center sm:text-left">
              Need help?{' '}
              <a
                href="https://revlet.me/support"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-600 hover:text-blue-700 underline underline-offset-2"
              >
                Visit Revlet Support
              </a>
            </p>
          </div>
        </div>
      </div>
    </AuthFrame>
  );
}
