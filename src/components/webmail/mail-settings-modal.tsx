"use client";

import { DevicePasswords } from './device-passwords';
import { useSecurityRequest } from './use-security-request';
import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { useRevletMail } from '@/context/revlet-mail-context';
import { MAIL_PAGE_SIZES, normalizeMailPageSize } from '@/lib/mail-pagination';
import { sanitizeEmailHtml } from '@/lib/html-sanitizer';
import {
  Settings,
  User,
  Sliders,
  Shield,
  Plus,
  Trash2,
  X,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  Check,
  Loader2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Edit3,
  Smartphone,
  KeyRound,
  Mail,
  Download,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link2,
  RemoveFormatting,
} from 'lucide-react';
import { StepUpMfaModal } from './step-up-mfa-modal';
import { cn } from '@/lib/utils';
import { sanitizeUserError } from '@/lib/sanitize-error';

interface GmailSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenRules?: () => void;
  initialTab?: SettingsTab;
}

type SettingsTab = 'general' | 'accounts' | 'snippets' | 'filters' | 'app-passwords' | 'signin-security' | 'password' | 'data-privacy';
const SETTINGS_TABS = ['general', 'accounts', 'snippets', 'filters', 'app-passwords', 'signin-security', 'password', 'data-privacy'];

export function GmailSettingsModal({
  isOpen,
  onClose,
  onOpenRules,
  initialTab,
}: GmailSettingsModalProps) {
  const security = useSecurityRequest();
  const {
    currentUser,
    sortedJmapIdentities,
    updateIdentityProfile,
    userSettings,
    updateUserSettings,
  } = useRevletMail();
  const { toast } = useToast();

  // Sign-in security state
  const [mfaTotpEnabled, setMfaTotpEnabled] = useState(false);
  const [mfaTotpSecret, setMfaTotpSecret] = useState<string | null>(null);
  const [mfaTotpUri, setMfaTotpUri] = useState<string | null>(null);
  const [mfaTotpQr, setMfaTotpQr] = useState<string | null>(null);
  const [mfaTotpCode, setMfaTotpCode] = useState('');

  useEffect(() => {
    if (!mfaTotpUri) {
      setMfaTotpQr(null);
      return;
    }
    QRCode.toDataURL(mfaTotpUri, { width: 176, margin: 1 })
      .then(setMfaTotpQr)
      .catch(() => setMfaTotpQr(null));
  }, [mfaTotpUri]);
  const [mfaPasskeys, setMfaPasskeys] = useState<Array<{ id: string; label: string; createdAt?: string }>>([]);
  const [mfaPasskeyLabel, setMfaPasskeyLabel] = useState('');
  const [mfaShowAddPasskey, setMfaShowAddPasskey] = useState(false);
  const [mfaLoading, setMfaLoading] = useState(true);
  const [mfaSecondaryEmail, setMfaSecondaryEmail] = useState('');
  const [mfaSecondaryVerified, setMfaSecondaryVerified] = useState(false);
  const [mfaEmailSent, setMfaEmailSent] = useState(false);
  const [mfaEmailCode, setMfaEmailCode] = useState('');
  const [mfaEnforced, setMfaEnforced] = useState(false);
  const [mfaBackupRemaining, setMfaBackupRemaining] = useState(0);
  const [mfaBackupCodes, setMfaBackupCodes] = useState<string[] | null>(null);
  const [mfaTotpDisableMode, setMfaTotpDisableMode] = useState(false);
  const [isStepUpOpen, setIsStepUpOpen] = useState(false);
  const [isExportingSiem, setIsExportingSiem] = useState(false);

  const downloadSiemNdjson = async (stepUpToken?: string) => {
    setIsExportingSiem(true);
    try {
      const headers: Record<string, string> = {};
      if (stepUpToken) headers['x-revlet-stepup'] = stepUpToken;
      const res = await fetch('/api/mail/audit/export?format=ndjson', { headers });
      if (res.status === 403) {
        const d = await res.json().catch(() => ({}));
        if (d.code === 'STEP_UP_REQUIRED' || /verification|step-up|mfa/i.test(d.error || '')) {
          setIsStepUpOpen(true);
          return;
        }
        throw new Error(d.error || 'Permission denied');
      }
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not download activity log');
      }
      const text = await res.text();
      const blob = new Blob([text], { type: 'application/x-ndjson' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `revletmail-activity-${new Date().toISOString().slice(0, 10)}.ndjson`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: 'Activity log downloaded' });
    } catch {
      toast({ title: 'Could not download activity log', variant: 'destructive' });
    } finally {
      setIsExportingSiem(false);
    }
  };

  const loadMfa = () => {
    setMfaLoading(true);
    fetch('/api/auth/mfa')
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.mfa) {
          setMfaEnforced(Boolean(d.enforceMfa));
          setMfaTotpEnabled(Boolean(d.mfa.totpEnabled));
          setMfaPasskeys(Array.isArray(d.mfa.passkeys) ? d.mfa.passkeys : []);
          setMfaSecondaryEmail(d.mfa.secondaryEmail || '');
          setMfaSecondaryVerified(Boolean(d.mfa.secondaryEmailVerified));
          setMfaBackupRemaining(Number(d.mfa.backupCodesRemaining || 0));
        }
      })
      .catch(() => {})
      .finally(() => setMfaLoading(false));
  };

  useEffect(() => {
    if (isOpen) loadMfa();
  }, [isOpen]);

  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [mobileView, setMobileView] = useState<'menu' | 'detail'>('menu');

  // Persist active tab in sessionStorage so reloads reopen the last tab
  const settingsTabStorageKey = `revletmail_settings_tab:${currentUser?.userId || currentUser?.email || 'default'}`;

  // General Settings State
  const [pageSize, setPageSize] = useState(() => normalizeMailPageSize(userSettings?.pageSize));
  const [undoSendSeconds, setUndoSendSeconds] = useState(String(userSettings?.undoSendSeconds ?? 5));
  const [defaultReplyBehavior, setDefaultReplyBehavior] = useState<'reply' | 'reply_all'>(
    userSettings?.defaultReplyMode || 'reply'
  );
  const [keyboardShortcuts, setKeyboardShortcuts] = useState(userSettings?.keyboardShortcuts ?? true);
  const [conversationView, setConversationView] = useState(userSettings?.conversationView ?? true);
  const [newestOnTop, setNewestOnTop] = useState(userSettings?.newestOnTop ?? false);
  const [desktopNotifications, setDesktopNotifications] = useState(
    userSettings?.desktopNotifications ?? false
  );

  // Identity & Signature State
  const [selectedIdentityId, setSelectedIdentityId] = useState<string>('');
  const [signatureName, setSignatureName] = useState('');
  const [signatureHtml, setSignatureHtml] = useState('');
  const [identityDrafts, setIdentityDrafts] = useState<
    Record<string, { displayName: string; signatureHtml: string }>
  >({});
  const [isSaving, setIsSaving] = useState(false);

  // Password Update State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // Blocked Senders State
  const [blockedSenders, setBlockedSenders] = useState<string[]>([]);
  const [newBlockedSender, setNewBlockedSender] = useState('');

  // Saved text State
  interface SnippetItem {
    id: string;
    title: string;
    body: string;
  }
  const [snippets, setSnippets] = useState<SnippetItem[]>([]);
  const [editingSnippetId, setEditingSnippetId] = useState<string | null>(null);
  const [snippetTitle, setSnippetTitle] = useState('');
  const [snippetBody, setSnippetBody] = useState('');
  const snippetEditorRef = useRef<HTMLDivElement>(null);

  const toSnippetHtml = (raw: string) => {
    if (!raw) return '';
    return raw.includes('<') && raw.includes('>')
      ? sanitizeEmailHtml(raw)
      : raw
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\n/g, '<br />');
  };

  const syncSnippetEditor = () => {
    if (!snippetEditorRef.current) return;
    const rawHtml = snippetEditorRef.current.innerHTML;
    const isEmpty = !snippetEditorRef.current.innerText.trim() && !/<(img|hr|ul|ol|li|a)\b/i.test(rawHtml);
    setSnippetBody(isEmpty ? '' : sanitizeEmailHtml(rawHtml));
  };

  const setSnippetEditorContent = (raw: string) => {
    const html = toSnippetHtml(raw);
    setSnippetBody(html);
    if (snippetEditorRef.current) {
      snippetEditorRef.current.innerHTML = html;
    }
  };

  const execSnippetFormat = (command: string, value?: string) => {
    if (!snippetEditorRef.current) return;
    snippetEditorRef.current.focus();
    document.execCommand(command, false, value);
    syncSnippetEditor();
  };

  const insertSnippetVariable = (token: string) => {
    if (!snippetEditorRef.current) return;
    snippetEditorRef.current.focus();
    document.execCommand('insertText', false, token);
    syncSnippetEditor();
  };

  const handleInsertSnippetLink = () => {
    const url = window.prompt('Enter URL (https://...)');
    if (!url) return;
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed) && !/^mailto:/i.test(trimmed)) return;
    execSnippetFormat('createLink', trimmed);
  };

  const persistSnippetsToServer = async (next: SnippetItem[]) => {
    try {
      const response = await fetch('/api/mail/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snippets: next }),
      });
      if (!response.ok) throw new Error('Could not save snippets.');
      return true;
    } catch {
      toast({ title: 'Could not save snippets', variant: 'destructive' });
      return false;
    }
  };

  const snippetStorageKey =
    currentUser?.userId || currentUser?.email
      ? `revlet_user_snippets:${String(currentUser.userId || currentUser.email).trim().toLowerCase()}`
      : null;

  const loadSnippets = async () => {
    try {
      localStorage.removeItem('revlet_user_snippets');
    } catch {}
    if (!snippetStorageKey) {
      setSnippets([]);
      return;
    }
    try {
      const res = await fetch('/api/mail/settings');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.snippets)) {
          setSnippets(data.snippets);
          localStorage.setItem(snippetStorageKey, JSON.stringify(data.snippets));
          return;
        }
      }
    } catch {}
    try {
      const saved = localStorage.getItem(snippetStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setSnippets(parsed);
          return;
        }
      }
    } catch {}
    setSnippets([]);
  };

  const generalDirty = pageSize !== normalizeMailPageSize(userSettings?.pageSize)
    || undoSendSeconds !== String(userSettings?.undoSendSeconds ?? 5)
    || defaultReplyBehavior !== (userSettings?.defaultReplyMode || 'reply')
    || keyboardShortcuts !== (userSettings?.keyboardShortcuts ?? true)
    || conversationView !== (userSettings?.conversationView ?? true)
    || newestOnTop !== (userSettings?.newestOnTop ?? false)
    || desktopNotifications !== (userSettings?.desktopNotifications ?? false);
  const identityDirty = sortedJmapIdentities.some(identity => {
    const draft = identity.id === selectedIdentityId
      ? { displayName: signatureName, signatureHtml } : identityDrafts[identity.id];
    if (!draft) return false;
    const email = identity.email.toLowerCase();
    const savedName = typeof window !== 'undefined' ? localStorage.getItem(`revlet_display_name_${email}`) : null;
    const savedSignature = typeof window !== 'undefined' ? localStorage.getItem(`revlet_signature_${email}`) : null;
    return draft.displayName !== (savedName ?? identity.name ?? '')
      || draft.signatureHtml !== (savedSignature ?? identity.htmlSignature ?? '');
  });
  const savedSnippet = snippets.find(snippet => snippet.id === editingSnippetId);
  const snippetDirty = snippetTitle !== (savedSnippet?.title ?? '') || snippetBody !== (savedSnippet?.body ?? '');
  const filtersDirty = JSON.stringify(blockedSenders) !== JSON.stringify(userSettings?.blockedSenders ?? []);
  const passwordDirty = Boolean(currentPassword || newPassword || confirmPassword);
  const dirtyByTab: Partial<Record<SettingsTab, boolean>> = {
    general: generalDirty, accounts: identityDirty, snippets: snippetDirty, filters: filtersDirty, password: passwordDirty,
  };
  const hasUnsavedChanges = Object.values(dirtyByTab).some(Boolean);

  useEffect(() => {
    if (!isOpen) return;
    let target = initialTab ?? 'general';
    try {
      const saved = sessionStorage.getItem(settingsTabStorageKey);
      if (!initialTab && saved && SETTINGS_TABS.includes(saved)) target = saved as SettingsTab;
    } catch {}
    setActiveTab(target);
    setMobileView(target === 'general' ? 'menu' : 'detail');
  }, [isOpen, initialTab, settingsTabStorageKey]);

  const switchTab = (next: SettingsTab) => {
    if (next !== activeTab && dirtyByTab[activeTab] && !window.confirm('This tab has unsaved edits. Switch tabs and keep editing later?')) return;
    setActiveTab(next);
    setMobileView('detail');
    try { sessionStorage.setItem(settingsTabStorageKey, next); } catch {}
  };

  const requestClose = () => {
    if (hasUnsavedChanges && !window.confirm('Discard unsaved settings changes?')) return;
    setEditingSnippetId(null);
    setSnippetTitle('');
    setSnippetBody('');
    onClose();
  };

  useEffect(() => {
    if (!isOpen || !hasUnsavedChanges) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedChanges, isOpen]);

  useEffect(() => {
    if (activeTab === 'snippets' && snippetEditorRef.current) {
      const targetHtml = toSnippetHtml(snippetBody);
      if (snippetEditorRef.current.innerHTML !== targetHtml && document.activeElement !== snippetEditorRef.current) {
        snippetEditorRef.current.innerHTML = targetHtml;
      }
    }
  }, [activeTab, editingSnippetId]);

  useEffect(() => {
    const handleOpenTab = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (isOpen && detail && SETTINGS_TABS.includes(detail)) {
        switchTab(detail as SettingsTab);
      }
    };
    window.addEventListener('revlet_open_settings_tab', handleOpenTab);
    return () => window.removeEventListener('revlet_open_settings_tab', handleOpenTab);
  });

  const handleSaveSnippet = async () => {
    const cleanedBody = sanitizeEmailHtml(snippetBody).trim();
    if (!snippetTitle.trim() || !cleanedBody) {
      toast({
        title: 'Title and content required',
        description: 'Please provide both a title and message template body.',
        variant: 'destructive',
      });
      return;
    }

    let next: SnippetItem[];
    if (editingSnippetId) {
      next = snippets.map((s) =>
        s.id === editingSnippetId
          ? { ...s, title: snippetTitle.trim(), body: cleanedBody }
          : s
      );
    } else {
      const newItem: SnippetItem = {
        id: `snip-${Date.now().toString(36)}`,
        title: snippetTitle.trim(),
        body: cleanedBody,
      };
      next = [newItem, ...snippets];
    }

    if (!await persistSnippetsToServer(next)) return;
    setSnippets(next);
    if (snippetStorageKey) {
      localStorage.setItem(snippetStorageKey, JSON.stringify(next));
    }
    window.dispatchEvent(new Event('revlet_snippets_updated'));

    setEditingSnippetId(null);
    setSnippetTitle('');
    setSnippetEditorContent('');
    toast({
      title: editingSnippetId ? 'Snippet updated' : 'Snippet created',
      description: 'Your template is ready to use in the compose window.',
    });
  };

  const handleDeleteSnippet = async (id: string) => {
    const next = snippets.filter((s) => s.id !== id);
    if (!await persistSnippetsToServer(next)) return;
    setSnippets(next);
    if (snippetStorageKey) {
      localStorage.setItem(snippetStorageKey, JSON.stringify(next));
    }
    window.dispatchEvent(new Event('revlet_snippets_updated'));
    if (editingSnippetId === id) {
      setEditingSnippetId(null);
      setSnippetTitle('');
      setSnippetEditorContent('');
    }
    toast({ title: 'Snippet deleted' });
  };

  // Sync identities selection when modal opens or identities load
  useEffect(() => {
    if (!isOpen) { setIdentityDrafts({}); setSelectedIdentityId(''); return; }
    if (!sortedJmapIdentities.length || sortedJmapIdentities.some(i => i.id === selectedIdentityId)) return;
    const active =
      sortedJmapIdentities.find((i) => i.id === selectedIdentityId) ||
      sortedJmapIdentities[0];
    const savedSig =
      typeof window !== 'undefined'
        ? localStorage.getItem(`revlet_signature_${active.email.toLowerCase()}`) ?? active.htmlSignature ?? ''
        : active.htmlSignature ?? '';
    const savedName =
      typeof window !== 'undefined'
        ? localStorage.getItem(`revlet_display_name_${active.email.toLowerCase()}`) ?? active.name ?? ''
        : active.name ?? '';

    setSelectedIdentityId(active.id);
    setSignatureName(savedName);
    setSignatureHtml(savedSig);
    setIdentityDrafts({});
  }, [isOpen, selectedIdentityId, sortedJmapIdentities]);

  // Load persisted user preferences from userSettings & localStorage when modal opens
  useEffect(() => {
    if (!isOpen) return;
    loadSnippets();
    setPasswordError(null);
    setPasswordSuccess(null);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    if (userSettings) {
      setPageSize(normalizeMailPageSize(userSettings.pageSize));
      setUndoSendSeconds(String(userSettings.undoSendSeconds ?? 5));
      setDefaultReplyBehavior(userSettings.defaultReplyMode || 'reply');
      setKeyboardShortcuts(userSettings.keyboardShortcuts ?? true);
      setConversationView(userSettings.conversationView ?? true);
      setNewestOnTop(userSettings.newestOnTop ?? false);
      setDesktopNotifications(userSettings.desktopNotifications ?? false);
      setBlockedSenders(userSettings.blockedSenders || []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleIdentityChange = (nextId: string) => {
    // 1. Stash current working edits for selectedIdentityId
    if (selectedIdentityId) {
      setIdentityDrafts((prev) => ({
        ...prev,
        [selectedIdentityId]: {
          displayName: signatureName,
          signatureHtml,
        },
      }));
    }

    // 2. Switch to nextId and populate its current values or cached draft
    setSelectedIdentityId(nextId);
    const draft = identityDrafts[nextId];
    if (draft) {
      setSignatureName(draft.displayName);
      setSignatureHtml(draft.signatureHtml);
    } else {
      const found = sortedJmapIdentities.find((i) => i.id === nextId);
      if (found) {
        const savedSig =
          typeof window !== 'undefined'
            ? localStorage.getItem(`revlet_signature_${found.email.toLowerCase()}`) ?? found.htmlSignature ?? ''
            : found.htmlSignature ?? '';
        const savedName =
          typeof window !== 'undefined'
            ? localStorage.getItem(`revlet_display_name_${found.email.toLowerCase()}`) ?? found.name ?? ''
            : found.name ?? '';
        setSignatureName(savedName);
        setSignatureHtml(savedSig);
      }
    }
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      // 1. Save general preferences to localStorage and server

      const saved = await updateUserSettings(
        {
          pageSize,
          undoSendSeconds: Number.isFinite(Number(undoSendSeconds)) ? Number(undoSendSeconds) : 5,
          defaultReplyMode: defaultReplyBehavior,
          keyboardShortcuts,
          conversationView,
          newestOnTop,
          desktopNotifications,
          blockedSenders,
        },
        true
      );

      if (!saved) return;

      // 2. Save only modified identity signatures and display names
      const allDrafts = {
        ...identityDrafts,
        ...(selectedIdentityId
          ? { [selectedIdentityId]: { displayName: signatureName, signatureHtml } }
          : {}),
      };


      for (const [idKey, draft] of Object.entries(allDrafts)) {
        const found = sortedJmapIdentities.find((i) => i.id === idKey);
        if (!found) continue;
        const nextName = draft.displayName.trim();
        const nextSig = draft.signatureHtml.trim();
        const emailLower = found.email.toLowerCase();
        const prevName = (
          (typeof window !== 'undefined'
            ? localStorage.getItem(`revlet_display_name_${emailLower}`)
            : null) ??
          found.name ??
          ''
        ).trim();
        const prevSig = (
          (typeof window !== 'undefined'
            ? localStorage.getItem(`revlet_signature_${emailLower}`)
            : null) ??
          found.htmlSignature ??
          ''
        ).trim();

        if (nextName === prevName && nextSig === prevSig) continue;

        await updateIdentityProfile({
          identityId: found.id,
          email: found.email,
          isPrimary: found.isPrimary ?? false,
          aliasId: found.aliasId,
          displayName: nextName,
          signatureHtml: nextSig,
        });
        if (typeof window !== 'undefined') {
          localStorage.setItem(`revlet_signature_${emailLower}`, draft.signatureHtml);
          localStorage.setItem(`revlet_display_name_${emailLower}`, draft.displayName);
        }
      }

      // Notify the app so thread list pagination, shortcuts, and senders update instantly
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('revlet_settings_updated'));
      }

      toast({
        title: 'Settings saved',
        description: 'Your preferences and signatures have been successfully updated.',
      });
      onClose();
    } catch (err: any) {
      toast({
        title: 'Error saving settings',
        description: sanitizeUserError(err, 'Could not save your preferences right now.'),
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdatePassword = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }

    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordError('New password must be between 8 and 128 characters long.');
      return;
    }

    if (!/[A-Za-z]/.test(newPassword) || !/[\d\W_]/.test(newPassword)) {
      setPasswordError('New password must include at least one letter and one number or symbol.');
      return;
    }

    if (newPassword === currentPassword) {
      setPasswordError('New password must be different from your current password.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setIsUpdatingPassword(true);
    try {
      const res = await security.request('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(sanitizeUserError(data.error, 'Failed to update password.'));
      }
      setPasswordSuccess('Your password has been successfully updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({
        title: 'Password changed',
        description: 'Your mailbox password has been updated.',
      });
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('revlet_settings_updated'));
      }
    } catch (err: any) {
      setPasswordError(sanitizeUserError(err, 'Failed to update password.'));
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleAddBlockedSender = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newBlockedSender.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      toast({
        title: 'Invalid email address',
        description: 'Enter a valid email address to block (e.g. spammer@domain.com).',
        variant: 'destructive',
      });
      return;
    }
    if (!blockedSenders.includes(clean)) {
      const updated = [...blockedSenders, clean];
      if (!await updateUserSettings({ blockedSenders: updated })) return;
      setBlockedSenders(updated);
      setNewBlockedSender('');
      toast({ title: `Blocked ${clean}` });
    } else {
      setNewBlockedSender('');
      toast({ title: `${clean} is already blocked` });
    }
  };

  const handleUnblock = async (email: string) => {
    const updated = blockedSenders.filter((s) => s !== email);
    if (!await updateUserSettings({ blockedSenders: updated })) return;
    setBlockedSenders(updated);
    toast({ title: `Unblocked ${email}` });
  };

  const settingsSections: Array<{
    id: SettingsTab;
    label: string;
    description: string;
    icon: React.ComponentType<{ className?: string }>;
    group: 'preferences' | 'security';
  }> = [
    {
      id: 'general',
      label: 'General',
      description: 'Reading, sending and notifications',
      icon: Sliders,
      group: 'preferences',
    },
    {
      id: 'accounts',
      label: 'Accounts & Signatures',
      description: 'Sending addresses and signatures',
      icon: User,
      group: 'preferences',
    },
    {
      id: 'snippets',
      label: 'Saved Text',
      description: 'Text you can insert while writing',
      icon: FileText,
      group: 'preferences',
    },
    {
      id: 'filters',
      label: 'Filters & Blocked Senders',
      description: 'Organize incoming mail',
      icon: Shield,
      group: 'preferences',
    },
    {
      id: 'app-passwords',
      label: 'App Passwords',
      description: 'Device passwords for IMAP, POP3 and SMTP',
      icon: Smartphone,
      group: 'security',
    },
    {
      id: 'signin-security',
      label: 'Sign-in Security',
      description: 'Passkeys, verification codes and account activity',
      icon: KeyRound,
      group: 'security',
    },
    {
      id: 'password',
      label: 'Password',
      description: 'Update your RevletMail account password',
      icon: Lock,
      group: 'security',
    },
    {
      id: 'data-privacy',
      label: 'Data & Privacy',
      description: 'Legal documents, data requests, and privacy contact',
      icon: Shield,
      group: 'security',
    },
  ];

  const activeSectionMeta =
    settingsSections.find((s) => s.id === activeTab) || settingsSections[0];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && requestClose()}>
      <DialogContent className="fixed inset-0 left-0 top-0 translate-x-0 translate-y-0 w-screen h-[100dvh] max-w-none max-h-none rounded-none border-0 shadow-none sm:inset-auto sm:left-[50%] sm:top-[50%] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:w-[92vw] sm:max-w-5xl sm:h-[82vh] sm:max-h-[82vh] sm:rounded-xl sm:border sm:border-slate-200 sm:shadow-xl flex flex-col p-0 overflow-hidden bg-white pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-slate-900 sm:py-0 [&>button]:hidden">
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 sm:px-6">
          {mobileView === 'detail' && (
            <button type="button" aria-label="Back to settings" onClick={() => {
              if (!dirtyByTab[activeTab] || window.confirm('This tab has unsaved edits. Go back and keep editing later?')) setMobileView('menu');
            }}
              className="-ml-2 grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 sm:hidden">
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
          )}
          <div className="min-w-0 flex-1">
            <DialogTitle className="truncate font-headline text-base font-bold tracking-tight text-slate-950">
              <span className="sm:hidden">{mobileView === 'detail' ? activeSectionMeta.label : 'Settings'}</span>
              <span className="hidden sm:inline">Settings</span>
            </DialogTitle>
            <p className="hidden text-xs text-slate-500 sm:block truncate">
              {activeSectionMeta.description}
            </p>
          </div>
          <button type="button" onClick={requestClose} aria-label="Close settings"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors">
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden sm:flex-row">
          {mobileView === 'menu' && (
            <nav aria-label="Settings sections" className="flex-1 overflow-y-auto overscroll-contain bg-slate-50 px-3 py-2 sm:hidden">
              {settingsSections.reduce((groups: Array<{ group: 'preferences' | 'security'; sections: typeof settingsSections }>, section) => {
                if (!groups.some((g) => g.group === section.group)) {
                  groups.push({ group: section.group, sections: [section] });
                } else {
                  const g = groups.find((g) => g.group === section.group)!;
                  g.sections.push(section);
                }
                return groups;
              }, []).map(({ group, sections }) => (
                <div key={group}>
                  <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {group === 'preferences' ? 'Preferences' : 'Security'}
                  </div>
                  {sections.map((section) => (
                    <button key={section.id} type="button"
                      onClick={() => switchTab(section.id)}
                      className="flex min-h-14 w-full items-center gap-3 border-b border-slate-200/80 px-2 py-2.5 text-left transition-colors active:bg-slate-100">
                      <section.icon className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-950">{section.label}</span>
                        <span className="mt-0.5 block text-xs text-slate-500">{section.description}</span>
                      </span>
                      <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
                    </button>
                  ))}
                  <div className="h-[1px] bg-slate-200 mb-1 mt-2" />
                </div>
              ))}
            </nav>
          )}

        {/* Desktop Left Sidebar Navigation — matches app.revlet.me RecursiveSidebar */}
          <nav
            aria-label="Settings sections"
            className="hidden sm:flex sm:w-60 sm:shrink-0 sm:flex-col border-r border-slate-200 bg-slate-50 p-3 space-y-0.5 overflow-y-auto custom-scrollbar select-none"
          >
            {settingsSections.reduce((groups: Array<{ group: 'preferences' | 'security'; sections: typeof settingsSections }>, section) => {
              if (!groups.some((g) => g.group === section.group)) {
                groups.push({ group: section.group, sections: [section] });
              } else {
                const g = groups.find((g) => g.group === section.group)!;
                g.sections.push(section);
              }
              return groups;
            }, []).map(({ group, sections }) => (
              <div key={group}>
                <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {group === 'preferences' ? 'Preferences' : 'Security'}
                </div>
                {sections.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => switchTab(tab.id as SettingsTab)}
                      className={cn(
                        'group w-full h-[34px] px-2.5 rounded-lg text-left text-xs transition-all duration-150 active:scale-[0.98] flex items-center gap-2.5',
                        isActive
                          ? 'bg-white text-slate-950 font-semibold border border-slate-200 shadow-xs'
                          : 'text-slate-700 font-medium hover:text-slate-950 hover:bg-slate-100 border border-transparent'
                      )}
                    >
                      <tab.icon className={cn('w-4 h-4 shrink-0 transition-all duration-150 group-hover:scale-110', isActive ? 'text-slate-950 stroke-[2]' : 'text-slate-500 group-hover:text-slate-700')} />
                      <span className="truncate">{tab.label}</span>
                    </button>
                  );
                })}
                <div className="h-[1px] bg-slate-200 mb-1 mt-2" />
              </div>
            ))}
          </nav>

          {/* Main Tab Content */}
          <div
            className={cn(
              'flex-1 min-w-0 overflow-y-auto overscroll-contain bg-slate-50/40 px-4 sm:px-6 py-4 sm:py-6 text-xs sm:text-sm text-slate-800 space-y-6 custom-scrollbar',
              mobileView === 'menu' ? 'hidden sm:block' : 'block'
            )}
          >
          {/* 1. GENERAL TAB */}
          {activeTab === 'general' && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-5 divide-y divide-slate-100 max-w-2xl">
              {/* Maximum Page Size */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <Label htmlFor="mail-page-size" className="text-xs font-semibold text-slate-900">Maximum conversations per page</Label>
                <div className="sm:col-span-2 flex items-center gap-2.5">
                  <div className="relative inline-flex items-center">
                    <select
                      id="mail-page-size"
                      aria-describedby="mail-page-size-help"
                      value={pageSize}
                      onChange={(e) => setPageSize(normalizeMailPageSize(Number(e.target.value)))}
                      className="h-8 pl-3 pr-9 appearance-none rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-slate-400 font-semibold cursor-pointer shadow-2xs"
                    >
                      {MAIL_PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  <span id="mail-page-size-help" className="text-[11px] leading-relaxed text-slate-500">Sets the limit for each page. With Conversation view off, counts individual messages.</span>
                </div>
              </div>

              {/* Undo Send */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-5">
                <div className="text-xs font-semibold text-slate-900">Undo Send</div>
                <div className="sm:col-span-2 flex items-center gap-3">
                  <div className="relative inline-flex items-center">
                    <select
                      value={undoSendSeconds}
                      onChange={(e) => setUndoSendSeconds(e.target.value)}
                      className="h-8 pl-3 pr-9 appearance-none rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-slate-400 font-semibold cursor-pointer shadow-2xs"
                    >
                      <option value="5">5 seconds</option>
                      <option value="10">10 seconds</option>
                      <option value="20">20 seconds</option>
                      <option value="30">30 seconds</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  <span className="text-[11px] text-slate-500">
                    Window to cancel an email after clicking send.
                  </span>
                </div>
              </div>

              {/* Default Reply Behavior */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-5">
                <div className="text-xs font-semibold text-slate-900">Default reply behavior</div>
                <div className="sm:col-span-2 flex items-center gap-6 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="defaultReply"
                      value="reply"
                      checked={defaultReplyBehavior === 'reply'}
                      onChange={() => setDefaultReplyBehavior('reply')}
                      className="accent-zinc-950 text-zinc-950 focus:ring-zinc-950 cursor-pointer"
                    />
                    <span className="font-medium text-slate-800">Reply</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="defaultReply"
                      value="reply_all"
                      checked={defaultReplyBehavior === 'reply_all'}
                      onChange={() => setDefaultReplyBehavior('reply_all')}
                      className="accent-zinc-950 text-zinc-950 focus:ring-zinc-950 cursor-pointer"
                    />
                    <span className="font-medium text-slate-800">Reply all</span>
                  </label>
                </div>
              </div>

              {/* Conversation View & Sort */}
              <div className="pt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Conversation view</div>
                  <div className="text-[11px] text-slate-500">Group related replies into threads</div>
                </div>
                <div className="sm:col-span-2 space-y-2.5 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={conversationView}
                      onChange={(e) => setConversationView(e.target.checked)}
                      className="rounded border-slate-300 accent-zinc-950 text-zinc-950 focus:ring-zinc-950 cursor-pointer"
                    />
                    <span className="font-medium text-slate-800">Group emails into conversations</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newestOnTop}
                      onChange={(e) => setNewestOnTop(e.target.checked)}
                      className="rounded border-slate-300 accent-zinc-950 text-zinc-950 focus:ring-zinc-950 cursor-pointer"
                    />
                    <span className="font-medium text-slate-800">Show newest messages on top inside threads</span>
                  </label>
                </div>
              </div>

              {/* Keyboard Shortcuts */}
              <div className="pt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Keyboard shortcuts</div>
                  <div className="text-[11px] text-slate-500">Navigate and act with single keys</div>
                </div>
                <div className="sm:col-span-2 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-5">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="keyboard-shortcuts"
                        checked={keyboardShortcuts === true}
                        onChange={() => {
                          setKeyboardShortcuts(true);
                          try {
                          } catch {}
                          void updateUserSettings({ keyboardShortcuts: true });
                        }}
                        className="accent-zinc-950 text-zinc-950 focus:ring-zinc-950 cursor-pointer"
                      />
                      <span className="font-medium text-slate-800">Keyboard shortcuts on</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="keyboard-shortcuts"
                        checked={keyboardShortcuts === false}
                        onChange={() => {
                          setKeyboardShortcuts(false);
                          try {
                          } catch {}
                          void updateUserSettings({ keyboardShortcuts: false });
                        }}
                        className="accent-zinc-950 text-zinc-950 focus:ring-zinc-950 cursor-pointer"
                      />
                      <span className="font-medium text-slate-800">Keyboard shortcuts off</span>
                    </label>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Use <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-mono">j</kbd>/<kbd className="px-1 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-mono">k</kbd> to navigate, <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-mono">e</kbd> to archive, <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-mono">r</kbd> to reply, <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-mono">s</kbd> to star, and <kbd className="px-1 py-0.5 bg-slate-100 border border-slate-200 rounded text-[10px] font-mono">?</kbd> for all shortcuts.
                  </p>
                </div>
              </div>

              {/* Desktop Notifications */}
              <div className="pt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div>
                  <div className="text-xs font-semibold text-slate-900">Desktop notifications</div>
                  <div className="text-[11px] text-slate-500">Browser alerts for new incoming mail</div>
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center gap-3 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={desktopNotifications}
                      onChange={async (e) => {
                        const checked = e.target.checked;
                        if (checked && typeof window !== 'undefined' && 'Notification' in window) {
                          const perm = await Notification.requestPermission();
                          if (perm !== 'granted') {
                            toast({
                              title: 'Notification permission denied',
                              description: 'Allow notifications in your browser settings to enable desktop alerts.',
                              variant: 'destructive',
                            });
                            setDesktopNotifications(false);
                            void updateUserSettings({ desktopNotifications: false });
                            return;
                          }
                        }
                        setDesktopNotifications(checked);
                        void updateUserSettings({ desktopNotifications: checked });
                      }}
                      className="rounded border-slate-300 accent-zinc-950 text-zinc-950 focus:ring-zinc-950 cursor-pointer"
                    />
                    <span className="font-medium text-slate-800">New mail desktop notifications</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* 2. ACCOUNTS & SIGNATURES TAB */}
          {activeTab === 'accounts' && (
            <div className="space-y-6 max-w-3xl">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-6 divide-y divide-slate-100">
                <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Send Mail As</h3>
                    <p className="text-[11px] text-slate-500">
                      Select which address to configure display name and signature for.
                    </p>
                  </div>
                  <div className="relative inline-flex items-center max-w-full">
                    <select
                      value={selectedIdentityId}
                      onChange={(e) => handleIdentityChange(e.target.value)}
                      className="h-8 pl-3 pr-9 appearance-none rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-zinc-900 cursor-pointer shadow-2xs truncate"
                    >
                      {sortedJmapIdentities.map((id) => (
                        <option key={id.id} value={id.id}>
                          {id.email} {id.isPrimary ? '(Default)' : ''}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                {/* Display Name */}
                <div className="space-y-1.5 pt-2">
                  <Label className="text-xs font-semibold text-slate-800">
                    Sender Display Name:
                  </Label>
                  <Input
                    type="text"
                    value={signatureName}
                    onChange={(e) => setSignatureName(e.target.value)}
                    placeholder="e.g. John Doe"
                    className="h-8 text-xs bg-white"
                  />
                </div>

                {/* Signature Editor */}
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold text-slate-800">
                      Email Signature:
                    </Label>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-400">
                        Automatically appended to outgoing emails (supports HTML)
                      </span>
                      {signatureHtml && (
                        <button
                          type="button"
                          onClick={() => setSignatureHtml('')}
                          className="text-[11px] font-medium text-rose-600 hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                  <Textarea
                    value={signatureHtml}
                    onChange={(e) => setSignatureHtml(e.target.value)}
                    placeholder="Enter your email signature or HTML..."
                    rows={5}
                    className="text-xs font-mono bg-white resize-y"
                  />
                  {signatureHtml.trim() && (
                    <div className="mt-2 rounded-lg border border-slate-200 bg-white p-3 space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Signature Preview
                      </div>
                      <div
                        className="text-xs text-slate-700 prose prose-sm max-w-none"
                        dangerouslySetInnerHTML={{
                          __html: sanitizeEmailHtml(
                            signatureHtml.includes('<')
                              ? signatureHtml
                              : signatureHtml.replace(/\n/g, '<br />')
                          ),
                        }}
                      />
                    </div>
                )}
              </div>
              </div>
              </div>
            </div>
          )}

          {/* 3. SNIPPETS & TEMPLATES TAB */}
          {activeTab === 'snippets' && (
            <div className="space-y-6 max-w-3xl">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-6 divide-y divide-slate-100">
                <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Custom Snippets &amp; Templates</h3>
                  <p className="text-[11px] text-slate-500">
                    Create reusable response snippets with dynamic variables. Access them directly in the compose window.
                  </p>
                </div>
                {editingSnippetId && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditingSnippetId(null);
                      setSnippetTitle('');
                      setSnippetBody('');
                    }}
                    className="h-7 text-xs bg-white text-slate-600"
                  >
                    + New Snippet
                  </Button>
                )}
              </div>

              {/* Snippet Editor Card */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200/80 space-y-3.5">
                <div className="font-semibold text-slate-800 text-xs flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-600" />
                  <span>{editingSnippetId ? 'Edit Snippet' : 'Create New Snippet'}</span>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Snippet Title</Label>
                  <Input
                    value={snippetTitle}
                    onChange={(e) => setSnippetTitle(e.target.value)}
                    placeholder="e.g. Follow-up on Inquiry"
                    className="h-8 text-xs bg-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs font-semibold text-slate-700">Template Content (Rich HTML)</Label>
                    <div className="flex items-center gap-1 text-[11px] text-slate-500">
                      <span>Click to insert:</span>
                      <button
                        type="button"
                        onClick={() => insertSnippetVariable('{{first_name}}')}
                        className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-mono text-[10px] border border-slate-200 cursor-pointer"
                      >
                        {"{{first_name}}"}
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippetVariable('{{my_name}}')}
                        className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-mono text-[10px] border border-slate-200 cursor-pointer"
                      >
                        {"{{my_name}}"}
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippetVariable('{{date}}')}
                        className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 hover:bg-slate-200 font-mono text-[10px] border border-slate-200 cursor-pointer"
                      >
                        {"{{date}}"}
                      </button>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white overflow-hidden focus-within:ring-2 focus-within:ring-zinc-900/10 focus-within:border-zinc-400">
                    <div className="flex items-center gap-0.5 px-2 py-1 border-b border-slate-100 bg-slate-50/80">
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('bold');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Bold"
                        aria-label="Bold"
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('italic');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Italic"
                        aria-label="Italic"
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('underline');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Underline"
                        aria-label="Underline"
                      >
                        <Underline className="w-3.5 h-3.5" />
                      </button>
                      <div className="w-px h-3.5 bg-slate-200 mx-1" />
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('insertUnorderedList');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Bulleted list"
                        aria-label="Bulleted list"
                      >
                        <List className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('insertOrderedList');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Numbered list"
                        aria-label="Numbered list"
                      >
                        <ListOrdered className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleInsertSnippetLink();
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Insert link"
                        aria-label="Insert link"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          execSnippetFormat('removeFormat');
                        }}
                        className="p-1.5 rounded hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 transition-colors"
                        title="Clear formatting"
                        aria-label="Clear formatting"
                      >
                        <RemoveFormatting className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div
                      ref={snippetEditorRef}
                      contentEditable
                      suppressContentEditableWarning
                      onPaste={(event) => {
                        event.preventDefault();
                        document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
                      }}
                      onInput={syncSnippetEditor}
                      onBlur={syncSnippetEditor}
                      data-placeholder="Hi {{first_name}}, thank you for reaching out..."
                      className="min-h-[120px] max-h-56 overflow-y-auto px-3 py-2 text-xs text-slate-800 leading-relaxed outline-none prose prose-sm max-w-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-blue-600 [&_a]:underline empty:before:content-[attr(data-placeholder)] empty:before:text-slate-400"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  {editingSnippetId && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditingSnippetId(null);
                        setSnippetTitle('');
                        setSnippetEditorContent('');
                      }}
                      className="h-7 text-xs text-slate-600"
                    >
                      Cancel
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveSnippet}
                    className="h-7 px-3.5 text-xs bg-zinc-950 hover:bg-zinc-800 text-white font-medium rounded-lg"
                  >
                    {editingSnippetId ? 'Update Snippet' : 'Save Snippet'}
                  </Button>
                </div>
              </div>

              {/* Saved Snippets List */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-900 text-xs">
                  Your Saved Snippets ({snippets.length})
                </div>
                {snippets.length === 0 ? (
                  <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-slate-400 text-xs">
                    No custom snippets yet. Create one above to speed up email drafting.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2">
                    {snippets.map((snip) => (
                      <div
                        key={snip.id}
                        className="p-3 bg-white border border-slate-200 rounded-xl flex items-start justify-between gap-3 shadow-2xs hover:border-slate-300 transition-colors"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-semibold text-slate-900 text-xs flex items-center gap-2">
                            <FileText className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                            <span className="truncate">{snip.title}</span>
                          </div>
                          <div
                            className="text-[11px] text-slate-600 line-clamp-3 leading-relaxed [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_a]:text-blue-600 [&_a]:underline"
                            dangerouslySetInnerHTML={{
                              __html: toSnippetHtml(snip.body),
                            }}
                          />
                        </div>
                        <div className="flex items-center gap-1 shrink-0 pt-0.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              setEditingSnippetId(snip.id);
                              setSnippetTitle(snip.title);
                              setSnippetEditorContent(snip.body);
                            }}
                            className="h-7 w-7 text-slate-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg"
                            title="Edit snippet"
                            aria-label={`Edit snippet ${snip.title}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDeleteSnippet(snip.id)}
                            className="h-7 w-7 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                            title="Delete snippet"
                            aria-label={`Delete snippet ${snip.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
          )}

          {/* 7. PASSWORD TAB */}
          {activeTab === 'password' && (
            <div className="space-y-6 max-w-xl">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-5 divide-y divide-slate-100">
                <div className="space-y-1">
                <h3 className="font-bold text-slate-900 text-sm">Change Mailbox Password</h3>
                <p className="text-[11px] text-slate-500">
                  Update the password you use to sign in to RevletMail. New password must be at least 8 characters long.
                </p>
              </div>

              {passwordError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200/80 flex items-start gap-2.5 text-xs text-rose-800 animate-in fade-in">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed flex-1">{passwordError}</div>
                </div>
              )}

              {passwordSuccess && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200/80 flex items-start gap-2.5 text-xs text-emerald-800 animate-in fade-in">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed flex-1">{passwordSuccess}</div>
                </div>
              )}

              <form onSubmit={handleUpdatePassword} className="space-y-4 pt-1">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-800">Current Password</Label>
                  <div className="relative">
                    <Input
                      type={showCurrentPass ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="h-8 text-xs bg-white pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPass(!showCurrentPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showCurrentPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-800">New Password</Label>
                  <div className="relative">
                    <Input
                      type={showNewPass ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="h-8 text-xs bg-white pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPass(!showNewPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showNewPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <div className="pt-1 space-y-1 text-[11px]">
                    <div className={cn('flex items-center gap-1.5', newPassword.length >= 8 && newPassword.length <= 128 ? 'text-emerald-600' : 'text-slate-400')}>
                      <Check className="w-3 h-3" />
                      <span>8–128 characters</span>
                    </div>
                    <div className={cn('flex items-center gap-1.5', /[A-Za-z]/.test(newPassword) && /[\d\W_]/.test(newPassword) ? 'text-emerald-600' : 'text-slate-400')}>
                      <Check className="w-3 h-3" />
                      <span>At least one letter and one number or symbol</span>
                    </div>
                    {newPassword.length > 0 && currentPassword.length > 0 && newPassword === currentPassword && (
                      <div className="text-rose-600">Must be different from your current password</div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-800">Confirm New Password</Label>
                  <div className="relative">
                    <Input
                      type={showConfirmPass ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="h-8 text-xs bg-white pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPass(!showConfirmPass)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showConfirmPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

              </form>
              </div>
            </div>
          )}

          {/* 4. FILTERS & BLOCKED SENDERS TAB */}
          {activeTab === 'filters' && (
            <div className="space-y-6 max-w-3xl">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-6 divide-y divide-slate-100">
                {/* Blocked Senders Section */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Blocked Senders</h3>
                    <p className="text-[11px] text-slate-500">
                      Messages from these addresses will be automatically moved to Spam or Trash.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleAddBlockedSender} className="flex gap-2">
                  <Input
                    type="email"
                    value={newBlockedSender}
                    onChange={(e) => setNewBlockedSender(e.target.value)}
                    placeholder="Enter email to block (e.g. spammer@example.com)..."
                    className="h-8 text-xs bg-white flex-1"
                  />
                  <Button type="submit" size="sm" className="h-8 px-3 text-xs gap-1.5 bg-slate-900 hover:bg-slate-800 text-white">
                    <Plus className="w-3.5 h-3.5" />
                    Block
                  </Button>
                </form>

                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white overflow-hidden shadow-2xs">
                  {blockedSenders.length === 0 ? (
                    <div className="p-4 text-center text-slate-400 text-xs">
                      No blocked senders. You can block senders above.
                    </div>
                  ) : (
                    blockedSenders.map((email) => (
                      <div
                        key={email}
                        className="flex items-center justify-between p-2.5 text-xs hover:bg-slate-50 transition-colors"
                      >
                        <span className="font-mono text-slate-700 font-medium">{email}</span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleUnblock(email)}
                          className="h-7 px-2 text-rose-600 hover:text-rose-800 hover:bg-rose-50 text-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1" />
                          Unblock
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Filter Rules Section */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-slate-900 text-xs">Email Filter Rules</h4>
                  <p className="text-[11px] text-slate-500">
                    Configure automatic rules to filter, star, or organize incoming mail.
                  </p>
                </div>
                {onOpenRules && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenRules();
                    }}
                    className="h-8 text-xs font-semibold border-slate-300 text-slate-800 hover:bg-slate-100 gap-1.5"
                  >
                    <Sliders className="w-3.5 h-3.5 text-slate-700" />
                    <span>Open Filter Rule Builder</span>
                  </Button>
                )}
              </div>
            </div>
          </div>
          )}

          {/* 5. APP PASSWORDS TAB */}
          {activeTab === 'app-passwords' && (
            <div className="space-y-6 max-w-2xl">
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
                <div className="space-y-1">
                  <h3 className="font-bold text-slate-900 text-sm">App Passwords</h3>
                  <p className="text-[11px] text-slate-500">
                    Create device passwords to sign in to IMAP, POP3 and SMTP clients (e.g. Apple Mail, Outlook, Thunderbird).
                  </p>
                </div>
                {currentUser?.email && <DevicePasswords key={currentUser.email} email={currentUser.email} />}
              </div>
            </div>
          )}

          {/* 6. SIGN-IN SECURITY TAB */}
          {activeTab === 'signin-security' && (
            <div className="space-y-5 max-w-2xl">
              {mfaLoading ? (
                <div className="space-y-4">
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-4 animate-pulse"
                    >
                      <div className="space-y-2 flex-1">
                        <div className="h-4 w-40 rounded bg-slate-200" />
                        <div className="h-3 w-64 rounded bg-slate-100" />
                      </div>
                      <div className="h-8 w-24 rounded-lg bg-slate-200 shrink-0" />
                    </div>
                  ))}
                </div>
              ) : (
                <>
              {/* 2-Step Verification Overview Banner */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-zinc-900" />
                    <span className="font-semibold text-xs text-slate-900">2-Step Verification</span>
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-full text-[10px] font-semibold',
                        mfaTotpEnabled || mfaPasskeys.length > 0 || mfaSecondaryVerified
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-700'
                      )}
                    >
                      {mfaTotpEnabled || mfaPasskeys.length > 0 || mfaSecondaryVerified ? 'On' : 'Off'}
                    </span>
                    {mfaEnforced && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800">
                        Required by Organization
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Protect your RevletMail account with an authenticator app, passkeys, recovery email, and single-use backup codes.
                  </p>
                </div>
                <div className="text-[11px] font-medium text-slate-600">
                  {[mfaTotpEnabled, mfaPasskeys.length > 0, mfaSecondaryVerified].filter(Boolean).length} active method(s)
                </div>
              </div>

              {/* Authenticator App */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-slate-700" />
                    <span className="font-semibold text-xs text-slate-900">Authenticator App</span>
                  </div>
                  <span
                    className={cn(
                      'text-[11px] font-medium px-2 py-0.5 rounded-full',
                      mfaTotpEnabled ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600'
                    )}
                  >
                    {mfaTotpEnabled ? 'Enrolled' : 'Not enrolled'}
                  </span>
                </div>
                {mfaTotpEnabled && !mfaTotpDisableMode && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500">
                      6-digit time-based verification codes are active.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setMfaTotpDisableMode(true);
                      }}
                      className="h-7 px-2.5 text-[11px] text-rose-600 border-rose-200 hover:bg-rose-50"
                    >
                      Disable Authenticator
                    </Button>
                  </div>
                )}
                {mfaTotpEnabled && mfaTotpDisableMode && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={async () => {
                        const res = await security.request('/api/auth/mfa', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: 'totp_disable' }),
                        });
                        const d = await res.json();
                        if (d.ok) {
                          setMfaTotpDisableMode(false);
                          toast({ title: 'Authenticator App disabled' });
                          loadMfa();
                        } else {
                          toast({ title: sanitizeUserError(d.error, 'Could not disable Authenticator'), variant: 'destructive' });
                        }
                      }}
                      className="h-8 text-xs"
                    >
                      Confirm Disable
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setMfaTotpDisableMode(false);
                      }}
                      className="h-8 text-xs"
                    >
                      Cancel
                    </Button>
                  </div>
                )}
                {!mfaTotpEnabled && !mfaTotpSecret && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const res = await security.request('/api/auth/mfa', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'totp_setup' }),
                      });
                      const d = await res.json();
                      if (d.ok) {
                        setMfaTotpSecret(d.secret);
                        setMfaTotpUri(d.otpauthUri);
                      }
                    }}
                  >
                    Setup Authenticator App
                  </Button>
                )}
                {mfaTotpSecret && (
                  <div className="space-y-3 pt-3 border-t border-slate-100">
                    <p className="text-xs text-slate-600">
                      Scan this QR code with your authenticator app, or enter the key manually:
                    </p>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                      {mfaTotpQr && (
                        <div className="p-2 rounded-lg bg-white border border-slate-200 shrink-0">
                          <img src={mfaTotpQr} alt="Authenticator QR Code" className="w-36 h-36" />
                        </div>
                      )}
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="text-[11px] font-medium text-slate-600">Setup Key</div>
                        <div className="p-2 rounded bg-slate-50 border font-mono text-xs select-all break-all">
                          {mfaTotpSecret}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        value={mfaTotpCode}
                        onChange={(e) => setMfaTotpCode(e.target.value)}
                        placeholder="6-digit code"
                        maxLength={6}
                        className="h-8 w-36 font-mono text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={async () => {
                          const res = await security.request('/api/auth/mfa', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'totp_enable', code: mfaTotpCode }),
                          });
                          const d = await res.json();
                          if (d.ok) {
                            setMfaTotpSecret(null);
                            setMfaTotpUri(null);
                            setMfaTotpCode('');
                            toast({ title: 'Authenticator App Enabled' });
                            loadMfa();
                          } else {
                            toast({ title: sanitizeUserError(d.error, 'Invalid code'), variant: 'destructive' });
                          }
                        }}
                      >
                        Verify &amp; Enable
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Passkeys */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-slate-700" />
                    <span className="font-semibold text-xs text-slate-900">Passkeys &amp; Security Keys</span>
                  </div>
                  <span className="text-[11px] font-medium text-slate-600">{mfaPasskeys.length} registered</span>
                </div>
                {mfaPasskeys.length > 0 && (
                  <div className="space-y-1.5">
                    {mfaPasskeys.map((pk) => (
                      <div
                        key={pk.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200/70"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-800 truncate">{pk.label || 'Passkey'}</div>
                          {pk.createdAt && (
                            <div className="text-[10px] text-slate-500">
                              Added {new Date(pk.createdAt).toLocaleDateString()}
                            </div>
                          )}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            const res = await security.request('/api/auth/mfa', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ action: 'passkey_remove', credentialId: pk.id }),
                            });
                            const d = await res.json();
                            if (d.ok) {
                              toast({ title: 'Passkey removed' });
                              loadMfa();
                            } else {
                              toast({ title: sanitizeUserError(d.error, 'Could not remove passkey'), variant: 'destructive' });
                            }
                          }}
                          className="h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                {!mfaShowAddPasskey ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setMfaPasskeyLabel('');
                      setMfaShowAddPasskey(true);
                    }}
                  >
                    Register Passkey
                  </Button>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-end gap-2 pt-1">
                    <div className="space-y-1 flex-1 max-w-xs">
                      <Label className="text-xs text-slate-700">Device or passkey name</Label>
                      <Input
                        value={mfaPasskeyLabel}
                        onChange={(e) => setMfaPasskeyLabel(e.target.value)}
                        placeholder="Enter device name"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setMfaPasskeyLabel('');
                          setMfaShowAddPasskey(false);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={async () => {
                          if (typeof window === 'undefined' || !window.PublicKeyCredential) {
                            toast({ title: 'Passkeys are not supported in this browser.', variant: 'destructive' });
                            return;
                          }
                          try {
                            const optRes = await security.request('/api/auth/mfa', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ action: 'passkey_register_options' }),
                            });
                            const opt = await optRes.json();
                            if (!opt.ok) throw new Error(opt.error);
                            const toBuf = (s: string) => {
                              const b = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
                              const a = new Uint8Array(b.length);
                              for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
                              return a.buffer;
                            };
                            const toB64u = (buf: ArrayBuffer) => {
                              const bytes = new Uint8Array(buf);
                              let str = '';
                              for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
                              return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
                            };
                            const cred = (await navigator.credentials.create({
                              publicKey: {
                                challenge: toBuf(opt.challenge),
                                rp: opt.rp,
                                user: { id: toBuf(opt.user.id), name: opt.user.name, displayName: opt.user.displayName },
                                authenticatorSelection: { userVerification: 'required' },
                                excludeCredentials: (opt.excludeCredentials || []).map(({ id }: { id: string }) => ({ id: toBuf(id), type: 'public-key' as const })),
                                pubKeyCredParams: [{ alg: -7, type: 'public-key' }, { alg: -257, type: 'public-key' }],
                                timeout: 60000,
                              },
                            })) as PublicKeyCredential | null;
                            if (!cred) return;
                            const resp = cred.response as AuthenticatorAttestationResponse;
                            const ver = await security.request('/api/auth/mfa', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                action: 'passkey_register_verify',
                                credentialId: toB64u(cred.rawId),
                                attestationObject: toB64u(resp.attestationObject),
                                clientDataJSON: toB64u(resp.clientDataJSON),
                                label: mfaPasskeyLabel.trim() || 'Passkey',
                              }),
                            });
                            const vd = await ver.json();
                            if (!vd.ok) throw new Error(vd.error);
                            setMfaPasskeyLabel('');
                            setMfaShowAddPasskey(false);
                            toast({ title: 'Passkey registered' });
                            loadMfa();
                          } catch (e: any) {
                            toast({ title: sanitizeUserError(e, 'Passkey registration failed'), variant: 'destructive' });
                          }
                        }}
                      >
                        Continue
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Secondary Email */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-slate-700" />
                    <span className="font-semibold text-xs text-slate-900">Secondary Recovery Email</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-medium text-slate-600">
                      {mfaSecondaryVerified ? 'Verified' : 'Not verified'}
                    </span>
                    {mfaSecondaryEmail && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          const res = await security.request('/api/auth/mfa', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'secondary_email_remove' }),
                          });
                          const d = await res.json();
                          if (d.ok) {
                            setMfaSecondaryEmail('');
                            setMfaSecondaryVerified(false);
                            setMfaEmailSent(false);
                            toast({ title: 'Recovery email removed' });
                            loadMfa();
                          } else {
                            toast({ title: sanitizeUserError(d.error, 'Could not remove recovery email'), variant: 'destructive' });
                          }
                        }}
                        className="h-6 px-2 text-[11px] text-rose-600 hover:bg-rose-50"
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    type="email"
                    value={mfaSecondaryEmail}
                    onChange={(e) => setMfaSecondaryEmail(e.target.value)}
                    placeholder="backup@example.com"
                    className="h-8 text-xs max-w-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const res = await security.request('/api/auth/mfa', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'secondary_email_send', secondaryEmail: mfaSecondaryEmail }),
                      });
                      const d = await res.json();
                      if (d.ok) {
                        setMfaEmailSent(true);
                        toast({ title: 'Verification code sent' });
                      } else {
                        toast({ title: sanitizeUserError(d.error, 'Could not send code'), variant: 'destructive' });
                      }
                    }}
                  >
                    Send Code
                  </Button>
                </div>
                {mfaEmailSent && (
                  <div className="flex items-center gap-2">
                    <Input
                      value={mfaEmailCode}
                      onChange={(e) => setMfaEmailCode(e.target.value)}
                      placeholder="6-digit code"
                      maxLength={6}
                      className="h-8 w-36 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={async () => {
                        const res = await security.request('/api/auth/mfa', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: 'secondary_email_verify', code: mfaEmailCode }),
                        });
                        const d = await res.json();
                        if (d.ok) {
                          setMfaEmailSent(false);
                          setMfaEmailCode('');
                          toast({ title: 'Secondary email verified' });
                          loadMfa();
                        } else {
                          toast({ title: sanitizeUserError(d.error, 'Invalid code'), variant: 'destructive' });
                        }
                      }}
                    >
                      Verify Email
                    </Button>
                  </div>
                )}
              </div>

              {/* Single-Use Backup Codes */}
              <div className="p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-slate-700" />
                    <span className="font-semibold text-xs text-slate-900">Backup Codes</span>
                  </div>
                  <span className="text-[11px] font-medium text-slate-600">
                    {mfaBackupRemaining} unused
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Save single-use recovery codes in a safe place so you can sign in if you lose access to your authenticator or passkey.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!mfaTotpEnabled && mfaPasskeys.length === 0 && !mfaSecondaryVerified}
                    onClick={async () => {
                      const res = await security.request('/api/auth/mfa', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'backup_codes_generate' }),
                      });
                      const d = await res.json();
                      if (d.ok && Array.isArray(d.codes)) {
                        setMfaBackupCodes(d.codes);
                        toast({ title: 'New backup codes generated' });
                        loadMfa();
                      } else {
                        toast({ title: sanitizeUserError(d.error, 'Could not generate backup codes'), variant: 'destructive' });
                      }
                    }}
                  >
                    {mfaBackupRemaining > 0 ? 'Regenerate Backup Codes' : 'Generate Backup Codes'}
                  </Button>
                  {mfaBackupCodes && mfaBackupCodes.length > 0 && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          navigator.clipboard?.writeText(mfaBackupCodes.join('\n'));
                          toast({ title: 'Backup codes copied' });
                        }}
                        className="text-xs"
                      >
                        Copy All
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          const blob = new Blob(
                            [`RevletMail Backup Codes (${currentUser?.email || ''})\n\n${mfaBackupCodes.join('\n')}\n`],
                            { type: 'text/plain;charset=utf-8' }
                          );
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = 'revletmail-backup-codes.txt';
                          a.click();
                          URL.revokeObjectURL(url);
                        }}
                        className="text-xs gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </Button>
                    </>
                  )}
                </div>
                {mfaBackupCodes && mfaBackupCodes.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-800">
                    {mfaBackupCodes.map((code) => (
                      <div key={code} className="px-2 py-1 rounded bg-white border border-slate-200 text-center select-all">
                        {code}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SIEM Audit Export (for Admin / Security / Compliance roles) */}
              {['ORG_ADMIN', 'SECURITY_ADMIN', 'COMPLIANCE_ADMIN'].includes(currentUser?.role || '') && (
                <div className="p-4 rounded-xl border border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-xs text-slate-900">Activity log</div>
                    <div className="text-[11px] text-slate-500">Download recent security activity</div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isExportingSiem}
                    onClick={() => void downloadSiemNdjson()}
                  >
                    {isExportingSiem ? (
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    {isExportingSiem ? 'Downloading…' : 'Download'}
                  </Button>
                </div>
              )}
                </>
              )}
            </div>
          )}
          </div>
        </div>

        {security.dialog}
        <StepUpMfaModal
          isOpen={isStepUpOpen}
          onClose={() => setIsStepUpOpen(false)}
          actionLabel="Verify it’s you to download the activity log."
          onVerified={(token) => {
            void downloadSiemNdjson(token);
          }}
        />

        {/* Footer */}
        <div
          className={cn(
            'px-4 sm:px-6 py-3 sm:py-3.5 border-t border-slate-200 bg-slate-50 shrink-0',
            mobileView === 'menu' ? 'hidden sm:flex' : 'flex'
          )}
        >
          <div className="flex-1 text-xs text-slate-500 space-y-1">
            <a
              href="https://revlet.me/privacy/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-600 hover:text-slate-900 underline"
            >
              Privacy Policy
            </a>
            <a
              href="https://revlet.me/terms/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-600 hover:text-slate-900 underline"
            >
              Terms of Service
            </a>
            <a
              href="https://revlet.me/cookies/"
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-600 hover:text-slate-900 underline"
            >
              Cookie Policy
            </a>
            <a
              href="https://app.revlet.me/management/settings#privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-600 hover:text-slate-900 underline"
            >
              Data Subject Rights (DSAR)
            </a>
          {activeTab === 'data-privacy' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200/80 bg-white p-4 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Legal &amp; Privacy Documents</h3>
                <p className="text-xs text-slate-500">
                  Review how RevletMail handles your data, or submit a data access, export, or deletion request.
                </p>
                <div className="flex flex-col gap-2 text-xs">
                  <a href="https://revlet.me/privacy/" target="_blank" rel="noopener noreferrer" className="text-slate-700 hover:text-slate-950 underline">
                    Privacy Policy
                  </a>
                  <a href="https://revlet.me/terms/" target="_blank" rel="noopener noreferrer" className="text-slate-700 hover:text-slate-950 underline">
                    Terms of Service
                  </a>
                  <a href="https://revlet.me/cookies/" target="_blank" rel="noopener noreferrer" className="text-slate-700 hover:text-slate-950 underline">
                    Cookie Policy
                  </a>
                  <a href="https://app.revlet.me/management/settings#privacy" target="_blank" rel="noopener noreferrer" className="text-slate-700 hover:text-slate-950 underline">
                    Privacy &amp; Data Requests (Export / Erasure)
                  </a>
                  <a href="mailto:revlet@shivm.co" className="text-slate-700 hover:text-slate-950 underline">
                    Privacy Contact (revlet@shivm.co)
                  </a>
                </div>
              </div>
            </div>
          )}

            <a
              href="mailto:revlet@shivm.co"
              className="text-slate-600 hover:text-slate-900 underline"
            >
              Privacy Contact
            </a>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={requestClose}
              className="h-8 px-3.5 text-xs border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-950 rounded-lg shadow-2xs"
            >
              Cancel
            </Button>
            {activeTab === 'password' ? (
              <Button
                type="button"
                size="sm"
                onClick={() => handleUpdatePassword()}
                disabled={isUpdatingPassword}
                className="h-8 px-5 text-xs bg-zinc-950 hover:bg-zinc-800 text-white font-semibold rounded-lg shadow-xs flex items-center gap-1.5"
              >
                {isUpdatingPassword ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Updating Password...</span>
                  </>
                ) : (
                  'Update Password'
                )}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={handleSaveAll}
                disabled={isSaving}
                className="h-8 px-5 text-xs bg-zinc-950 hover:bg-zinc-800 text-white font-semibold rounded-lg shadow-xs"
              >
                {isSaving ? 'Saving...' : 'Save Changes'}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
