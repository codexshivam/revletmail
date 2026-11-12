"use client";

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useRevletMail } from '@/context/revlet-mail-context';

export default function RevletMailHomePage() {
  const router = useRouter();
  const { currentUser, isAuthLoading } = useRevletMail();

  useEffect(() => {
    if (!isAuthLoading) {
      if (currentUser) {
        router.replace('/mail');
      } else {
        router.replace('/login');
      }
    }
  }, [currentUser, isAuthLoading, router]);

  return (
    <div className="h-screen w-full flex items-center justify-center bg-white select-none">
      <div className="flex flex-col items-center gap-2">
        <h1 className="text-[28px] font-bold text-zinc-950 tracking-tight font-headline">
          Revlet<span className="text-zinc-500 font-semibold">Mail</span>
        </h1>
        <div className="w-5 h-5 border-2 border-slate-300 border-t-blue-600 rounded-full animate-spin" />
      </div>
    </div>
  );
}
