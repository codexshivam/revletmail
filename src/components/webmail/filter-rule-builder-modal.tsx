"use client";

import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useRevletMail } from '@/context/revlet-mail-context';
import { VisualSieveRule, JmapFolderRole } from '@/types/schema';
import { Sliders, Plus, Trash2, ArrowRight, X, Filter, ChevronLeft, Edit3, Play } from 'lucide-react';

interface SieveRuleBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCriteria?: {
    field: 'from' | 'subject' | 'to' | 'body';
    value: string;
  };
}

export function SieveRuleBuilderModal({
  isOpen,
  onClose,
  initialCriteria,
}: SieveRuleBuilderModalProps) {
  const { currentUser } = useRevletMail();
  const rulesKey = currentUser ? `revletmail_sieve_rules:${currentUser.orgId}:${currentUser.userId}` : '';
  const { toast } = useToast();
  const [rules, setRules] = useState<VisualSieveRule[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);

  // New / Edit Rule Form State
  const [name, setName] = useState('');
  const [conditionField, setConditionField] = useState<'from' | 'subject' | 'to' | 'body'>('from');
  const [conditionOperator, setConditionOperator] = useState<'contains' | 'is' | 'starts_with'>('contains');
  const [conditionValue, setConditionValue] = useState('');
  const [action, setAction] = useState<'apply_folder' | 'mark_read' | 'star'>('apply_folder');
  const [actionTarget, setActionTarget] = useState<string>('archive');
  const [applyToExisting, setApplyToExisting] = useState(true);

  const loadRulesFromStorage = () => {
    try {
      const stored = localStorage.getItem(rulesKey);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setRules(parsed);
        }
      }
    } catch {
      // ignore
    }
  };

  // Load real rules from server & localStorage on mount and when opened
  useEffect(() => {
    let active = true;
    if (isOpen && rulesKey) {
      setRules([]);
      loadRulesFromStorage();
      fetch('/api/mail/settings', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (active && data?.ok && Array.isArray(data.sieveRules) && (data.persisted !== false || data.sieveRules.length > 0)) {
            setRules(data.sieveRules);
            try {
              localStorage.setItem(rulesKey, JSON.stringify(data.sieveRules));
            } catch {}
          }
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [isOpen, rulesKey]);

  // When opened with initialCriteria (e.g. from search filter "Create filter" button)
  useEffect(() => {
    if (isOpen && initialCriteria && initialCriteria.value) {
      setEditingRuleId(null);
      setConditionField(initialCriteria.field);
      setConditionValue(initialCriteria.value);
      setName(`Filter for ${initialCriteria.value}`);
      setIsCreating(true);
    }
  }, [isOpen, initialCriteria]);

  const savingRef = React.useRef(false);
  const saveRules = async (newRules: VisualSieveRule[], triggerApply = false) => {
    if (savingRef.current || !rulesKey) return false;
    savingRef.current = true;
    try {
      const res = await fetch('/api/mail/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sieveRules: newRules }),
      });
      if (!res.ok) throw new Error('Could not save filter.');
      setRules(newRules);
      try { localStorage.setItem(rulesKey, JSON.stringify(newRules)); } catch {}
      window.dispatchEvent(new Event('revlet_settings_updated'));
      if (triggerApply) window.dispatchEvent(new Event('revlet_sieve_run_now'));
      return true;
    } catch {
      toast({ title: 'Could not save filter', description: 'Try again.', variant: 'destructive' });
      return false;
    } finally {
      savingRef.current = false;
    }
  };

  const resetForm = () => {
    setIsCreating(false);
    setEditingRuleId(null);
    setName('');
    setConditionField('from');
    setConditionOperator('contains');
    setConditionValue('');
    setAction('apply_folder');
    setActionTarget('archive');
    setApplyToExisting(true);
  };

  const handleToggleRule = async (id: string, active: boolean) => {
    const updated = rules.map((r) => (r.id === id ? { ...r, is_active: active } : r));
    await saveRules(updated, active);
  };

  const handleEditRule = (rule: VisualSieveRule) => {
    setEditingRuleId(rule.id);
    setName(rule.name);
    setConditionField(rule.conditionField);
    setConditionOperator(rule.conditionOperator);
    setConditionValue(rule.conditionValue);
    setAction(rule.action === 'forward' ? 'apply_folder' : rule.action);
    setActionTarget((rule.actionTarget as string) || 'archive');
    setApplyToExisting(true);
    setIsCreating(true);
  };

  const handleDeleteRule = async (id: string) => {
    const updated = rules.filter((r) => r.id !== id);
    if (!await saveRules(updated)) return;
    if (editingRuleId === id) {
      resetForm();
    }
    toast({ title: 'Rule deleted' });
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !conditionValue.trim()) {
      toast({
        title: 'Validation error',
        description: 'Please provide both a rule name and a condition value.',
        variant: 'destructive',
      });
      return;
    }

    if (editingRuleId) {
      const updated = rules.map((r) =>
        r.id === editingRuleId
          ? {
              ...r,
              name: name.trim(),
              conditionField,
              conditionOperator,
              conditionValue: conditionValue.trim(),
              action,
              actionTarget: action === 'apply_folder' ? actionTarget : undefined,
            }
          : r
      );
      if (!await saveRules(updated, applyToExisting)) return;
      toast({
        title: 'Filter rule updated',
        description: `Rule "${name.trim()}" saved${applyToExisting ? ' and applied to matching Inbox mail' : ''}.`,
      });
      resetForm();
      return;
    }

    const newRule: VisualSieveRule = {
      id: `rule-${Date.now()}`,
      name: name.trim(),
      conditionField,
      conditionOperator,
      conditionValue: conditionValue.trim(),
      action,
      actionTarget: action === 'apply_folder' ? actionTarget : undefined,
      is_active: true,
    };

    const updated = [...rules, newRule];
    if (!await saveRules(updated, applyToExisting)) return;
    resetForm();
    toast({
      title: 'Filter rule created',
      description: `Rule "${newRule.name}" is now active${applyToExisting ? ' and applied to matching Inbox mail' : ''}.`,
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-full h-[100dvh] max-w-none max-h-none sm:w-[92vw] sm:max-w-3xl sm:h-[80vh] sm:max-h-[80vh] fixed inset-0 sm:inset-auto sm:left-[50%] sm:top-[50%] sm:translate-x-[-50%] sm:translate-y-[-50%] rounded-none sm:rounded-2xl border-0 sm:border border-slate-200 shadow-none sm:shadow-2xl flex flex-col p-0 overflow-hidden bg-white text-zinc-900 [&>button]:hidden">
        {/* Header with Title and Prominent X / Back Button */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="sm:hidden p-1.5 -ml-1 text-slate-600 hover:text-slate-950 hover:bg-slate-100 rounded-lg transition-colors"
              title="Back"
            >
              <ChevronLeft className="w-5 h-5 stroke-[2.25]" />
            </button>
            <div className="hidden sm:flex p-2 bg-zinc-100 text-zinc-900 rounded-lg border border-zinc-200 shrink-0">
              <Sliders className="w-5 h-5 stroke-[2.25]" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-bold text-slate-900 font-headline truncate">
                Email Filter Rules
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 font-normal hidden sm:block">
                Automatically star, archive, or organize incoming emails matching specific criteria.
              </DialogDescription>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            title="Close (Esc)"
          >
            <X className="w-5 h-5" />
            <span className="sr-only">Close</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 space-y-5">
          {/* Rules List Header */}
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
              Configured Rules ({rules.length})
            </h4>
            <div className="flex items-center gap-2">
              {rules.some((r) => r.is_active) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(new Event('revlet_sieve_run_now'));
                    }
                    toast({
                      title: 'Filters applied',
                      description: 'Evaluated active rules against Inbox messages.',
                    });
                  }}
                  className="h-8 text-xs font-medium border-slate-300 text-slate-700 hover:bg-slate-100 gap-1.5"
                >
                  <Play className="w-3 h-3 text-emerald-600" />
                  Run on Inbox
                </Button>
              )}
              {!isCreating && (
                <Button
                  size="sm"
                  onClick={() => {
                    resetForm();
                    setIsCreating(true);
                  }}
                  className="h-8 text-xs bg-zinc-950 hover:bg-zinc-800 text-white font-medium gap-1.5 shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Rule
                </Button>
              )}
            </div>
          </div>

          {/* New / Edit Rule Inline Form */}
          {isCreating && (
            <form
              onSubmit={handleCreateRule}
              className="p-5 border border-zinc-200 bg-zinc-50/70 rounded-xl space-y-4 animate-in fade-in"
            >
              <div className="flex items-center justify-between border-b border-zinc-200 pb-2.5">
                <span className="text-xs font-bold text-zinc-900">
                  {editingRuleId ? 'Edit Email Filter' : 'New Email Filter'}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetForm}
                  className="h-6 px-2 text-xs text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </Button>
              </div>

              <div>
                <Label className="text-xs font-semibold text-slate-800">Rule Name</Label>
                <Input
                  placeholder="e.g. Invoices, Newsletters, High Priority"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-8 text-xs bg-white mt-1"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-xs font-semibold text-slate-800">If Field</Label>
                  <Select
                    value={conditionField}
                    onValueChange={(v: any) => setConditionField(v)}
                  >
                    <SelectTrigger className="h-8 text-xs bg-white mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="from">Sender (From)</SelectItem>
                      <SelectItem value="subject">Subject Line</SelectItem>
                      <SelectItem value="to">Recipient (To / Cc)</SelectItem>
                      <SelectItem value="body">Message Body</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-800">Condition</Label>
                  <Select
                    value={conditionOperator}
                    onValueChange={(v: any) => setConditionOperator(v)}
                  >
                    <SelectTrigger className="h-8 text-xs bg-white mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="contains">Contains</SelectItem>
                      <SelectItem value="is">Exactly Matches</SelectItem>
                      <SelectItem value="starts_with">Starts With</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-xs font-semibold text-slate-800">Value</Label>
                  <Input
                    placeholder="e.g. invoice or @example.com"
                    value={conditionValue}
                    onChange={(e) => setConditionValue(e.target.value)}
                    className="h-8 text-xs bg-white mt-1"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <Label className="text-xs font-semibold text-slate-800">Then Do</Label>
                  <Select
                    value={action}
                    onValueChange={(v: any) => setAction(v)}
                  >
                    <SelectTrigger className="h-8 text-xs bg-white mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="apply_folder">Move to Folder</SelectItem>
                      <SelectItem value="star">Star Message</SelectItem>
                      <SelectItem value="mark_read">Mark as Read</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {action === 'apply_folder' && (
                  <div>
                    <Label className="text-xs font-semibold text-slate-800">Destination Folder</Label>
                    <Select
                      value={actionTarget}
                      onValueChange={(v) => setActionTarget(v)}
                    >
                      <SelectTrigger className="h-8 text-xs bg-white mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="archive">Archive</SelectItem>
                        <SelectItem value="trash">Trash</SelectItem>
                        <SelectItem value="spam">Spam / Junk</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={applyToExisting}
                    onChange={(e) => setApplyToExisting(e.target.checked)}
                    className="rounded border-slate-300 text-zinc-900 focus:ring-zinc-900 cursor-pointer"
                  />
                  <span>Also apply filter to matching conversations in Inbox</span>
                </label>
                <Button
                  size="sm"
                  type="submit"
                  className="h-8 px-4 text-xs bg-zinc-950 hover:bg-zinc-800 text-white font-medium"
                >
                  {editingRuleId ? 'Update & Apply Rule' : 'Save & Apply Rule'}
                </Button>
              </div>
            </form>
          )}

          {/* Existing Rules List */}
          {rules.length === 0 ? (
            <div className="p-8 border border-dashed border-slate-200 rounded-xl text-center space-y-2 bg-slate-50/50">
              <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
                <Filter className="w-5 h-5" />
              </div>
              <h5 className="text-xs font-semibold text-slate-700">No filter rules configured</h5>
              <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                Create rules to automatically sort, star, or route incoming messages matching specific senders or subjects.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
              {rules.map((rule) => (
                <div key={rule.id} className="p-3.5 flex items-center justify-between text-xs hover:bg-slate-50/60 transition-colors">
                  <div className="space-y-1">
                    <div className="flex items-center space-x-2">
                      <span className="font-semibold text-slate-900">{rule.name}</span>
                      <Badge variant="outline" className="text-[10px] text-slate-600 border-slate-300">
                        If {rule.conditionField} {rule.conditionOperator} &ldquo;{rule.conditionValue}&rdquo;
                      </Badge>
                    </div>
                    <div className="flex items-center space-x-1.5 text-slate-500 text-[11px]">
                      <ArrowRight className="w-3 h-3 text-slate-400" />
                      <span>
                        {rule.action === 'apply_folder' && `Move to ${rule.actionTarget}`}
                        {rule.action === 'star' && 'Star message'}
                        {rule.action === 'mark_read' && 'Mark as read'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2">
                    <Switch
                      checked={rule.is_active}
                      onCheckedChange={(checked) => handleToggleRule(rule.id, checked)}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleEditRule(rule)}
                      className="h-7 w-7 p-0 text-slate-400 hover:text-zinc-900 hover:bg-zinc-100"
                      title="Edit rule"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDeleteRule(rule.id)}
                      className="h-7 w-7 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      title="Delete rule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-end text-xs shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-8 text-xs font-medium border-slate-300 text-slate-700 hover:bg-slate-100"
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
