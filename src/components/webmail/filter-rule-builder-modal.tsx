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
import { sanitizeUserError } from '@/lib/sanitize-error';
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
  const [ruleStatus, setRuleStatus] = useState<'all' | 'active' | 'paused'>('all');
  const visibleRules = ruleStatus === 'all' ? rules : rules.filter(rule => rule.is_active === (ruleStatus === 'active'));
  const [isLoadingRules, setIsLoadingRules] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSavingRule, setIsSavingRule] = useState(false);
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

  const loadRulesFromStorage = React.useCallback(() => {
    if (!rulesKey) return;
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
  }, [rulesKey]);

  // Load real rules from server & localStorage on mount and when opened
  useEffect(() => {
    let active = true;
    if (!isOpen) {
      resetForm();
      setLoadError(null);
      return;
    }
    if (rulesKey) {
      loadRulesFromStorage();
      setIsLoadingRules(true);
      setLoadError(null);
      fetch('/api/mail/settings', { cache: 'no-store' })
        .then(async (r) => {
          const data = await r.json().catch(() => null);
          if (!r.ok || !data?.ok) throw new Error(data?.error || 'Could not load filter rules.');
          return data;
        })
        .then((data) => {
          if (active && Array.isArray(data.sieveRules) && (data.persisted !== false || data.sieveRules.length > 0)) {
            setRules(data.sieveRules);
            try {
              localStorage.setItem(rulesKey, JSON.stringify(data.sieveRules));
            } catch {}
          }
        })
        .catch((err) => {
          if (active) setLoadError(err instanceof Error ? err.message : 'Could not load filter rules.');
        })
        .finally(() => {
          if (active) setIsLoadingRules(false);
        });
    }
    return () => { active = false; };
  }, [isOpen, rulesKey, loadRulesFromStorage]);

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
  const saveRules = async (newRules: VisualSieveRule[], applyRuleId?: string) => {
    if (savingRef.current || !rulesKey) return false;
    savingRef.current = true;
    setIsSavingRule(true);
    try {
      const res = await fetch('/api/mail/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sieveRules: newRules }),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok || !result?.ok) throw new Error(result?.error || 'Could not save filter.');
      setRules(newRules);
      try { localStorage.setItem(rulesKey, JSON.stringify(newRules)); } catch {}
      window.dispatchEvent(new Event('revlet_settings_updated'));
      if (applyRuleId) window.dispatchEvent(new CustomEvent('revlet_sieve_run_now', { detail: applyRuleId }));
      return true;
    } catch (error) {
      toast({ title: 'Could not save filter', description: sanitizeUserError(error, 'Try again.'), variant: 'destructive' });
      return false;
    } finally {
      savingRef.current = false;
      setIsSavingRule(false);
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
    await saveRules(updated);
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
      if (!await saveRules(updated, applyToExisting ? editingRuleId : undefined)) return;
      toast({
        title: 'Filter rule updated',
        description: `Rule "${name.trim()}" saved.`,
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
    if (!await saveRules(updated, applyToExisting ? newRule.id : undefined)) return;
    resetForm();
    toast({
      title: 'Filter rule created',
      description: `Rule "${newRule.name}" is now active.`,
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-full h-[100dvh] max-w-none max-h-none sm:w-[92vw] sm:max-w-3xl sm:h-[80vh] sm:max-h-[80vh] fixed inset-0 sm:inset-auto sm:left-[50%] sm:top-[50%] sm:translate-x-[-50%] sm:translate-y-[-50%] rounded-none sm:rounded-2xl border-0 sm:border border-border shadow-none sm:shadow-2xl flex flex-col p-0 overflow-hidden bg-card text-foreground [&>button]:hidden">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-border bg-card flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              className="sm:hidden p-1.5 -ml-1 text-muted-foreground hover:text-foreground hover:bg-muted rounded-lg transition-colors"
              title="Back"
            >
              <ChevronLeft className="w-5 h-5 stroke-[2.25]" />
            </button>
            <div className="min-w-0">
              <DialogTitle className="text-lg font-semibold text-foreground font-headline tracking-tight truncate">
                Email Filter Rules
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground font-normal hidden sm:block mt-0.5">
                Automatically sort, star, or organize incoming emails matching specific criteria.
              </DialogDescription>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            title="Close (Esc)"
          >
            <X className="w-4 h-4" />
            <span className="sr-only">Close</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 space-y-6 bg-card">
          {/* Rules List Header */}
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-muted-foreground">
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
                  }}
                  className="h-8 text-xs font-medium border-border text-foreground hover:bg-muted gap-2"
                >
                  <Play className="w-3 h-3 text-foreground/90" />
                  Run on loaded Inbox mail
                </Button>
              )}
              {!isCreating && (
                <Button
                  size="sm"
                  onClick={() => {
                    resetForm();
                    setIsCreating(true);
                  }}
                  className="h-8 text-xs bg-primary hover:bg-primary/90 text-primary-foreground font-medium gap-2"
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
              className="p-5 border border-border bg-muted rounded-xl space-y-4 animate-in fade-in"
            >
              <div className="flex items-center justify-between border-b border-border pb-2.5">
                <span className="text-xs font-semibold text-foreground/90">
                  {editingRuleId ? 'Edit Email Filter' : 'New Email Filter'}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetForm}
                  className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </Button>
              </div>

              <div>
                <Label className="text-xs font-semibold text-foreground">Rule Name</Label>
                <Input
                  placeholder="e.g. Invoices, Newsletters, High Priority"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-8 text-xs bg-card mt-1"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-xs font-semibold text-foreground">If Field</Label>
                  <Select
                    value={conditionField}
                    onValueChange={(v: any) => setConditionField(v)}
                  >
                    <SelectTrigger className="h-8 text-xs bg-card mt-1">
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
                  <Label className="text-xs font-semibold text-foreground">Condition</Label>
                  <Select
                    value={conditionOperator}
                    onValueChange={(v: any) => setConditionOperator(v)}
                  >
                    <SelectTrigger className="h-8 text-xs bg-card mt-1">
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
                  <Label className="text-xs font-semibold text-foreground">Value</Label>
                  <Input
                    placeholder="e.g. invoice or @example.com"
                    value={conditionValue}
                    onChange={(e) => setConditionValue(e.target.value)}
                    className="h-8 text-xs bg-card mt-1"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <Label className="text-xs font-semibold text-foreground">Then Do</Label>
                  <Select
                    value={action}
                    onValueChange={(v: any) => setAction(v)}
                  >
                    <SelectTrigger className="h-8 text-xs bg-card mt-1">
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
                    <Label className="text-xs font-semibold text-foreground">Destination Folder</Label>
                    <Select
                      value={actionTarget}
                      onValueChange={(v) => setActionTarget(v)}
                    >
                      <SelectTrigger className="h-8 text-xs bg-card mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="archive">Archive</SelectItem>
                        <SelectItem value="inbox">Inbox</SelectItem>
                        <SelectItem value="trash">Trash</SelectItem>
                        <SelectItem value="spam">Spam / Junk</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <label className="flex items-center gap-2 text-xs text-foreground/90 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={applyToExisting}
                    onChange={(e) => setApplyToExisting(e.target.checked)}
                    className="rounded border-input text-foreground focus:ring-ring cursor-pointer"
                  />
                  <span>Also apply this filter to loaded Inbox mail</span>
                </label>
                <Button
                  size="sm"
                  type="submit"
                  disabled={isSavingRule}
                  className="h-8 px-4 text-xs bg-primary hover:bg-primary/90 text-primary-foreground font-medium"
                >
                  {isSavingRule ? 'Saving…' : editingRuleId ? 'Update filter' : 'Save filter'}
                </Button>
              </div>
            </form>
          )}

          {loadError && (
            <div role="alert" className="rounded-lg border border-status-error/35 bg-status-error-surface px-4 py-2.5 text-xs text-status-error">
              {loadError}
            </div>
          )}

          {rules.length > 0 && (
            <label className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
              Rules
              <select className="h-control rounded-control border border-input bg-background px-2" value={ruleStatus}
                onChange={(event) => {
                  const { value } = event.target;
                  if (value === 'all' || value === 'active' || value === 'paused') setRuleStatus(value);
                }}>
                <option value="all">All rules ({rules.length})</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
              </select>
            </label>
          )}
          {/* Existing Rules List */}
          {isLoadingRules && rules.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">Loading filter rules…</div>
          ) : rules.length === 0 ? (
            <div className="p-8 border border-dashed border-border rounded-xl text-center space-y-2 bg-muted">
              <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center mx-auto text-muted-foreground">
                <Filter className="w-5 h-5" />
              </div>
              <h5 className="text-xs font-semibold text-foreground/90">No filter rules configured</h5>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Create rules to automatically sort, star, or route incoming messages matching specific senders or subjects.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
              {visibleRules.length === 0 && <p role="status" className="p-4 text-sm text-muted-foreground">No {ruleStatus} rules.</p>}
              {visibleRules.map((rule) => (
                <div key={rule.id} className="px-5 py-4 flex items-center justify-between text-xs hover:bg-muted transition-colors">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm text-foreground">{rule.name}</span>
                      <Badge variant="outline" className="text-xs font-mono text-muted-foreground border-border bg-muted">
                        If {rule.conditionField} {rule.conditionOperator} &ldquo;{rule.conditionValue}&rdquo;
                      </Badge>
                    </div>
                    <div className="flex items-center space-x-1.5 text-muted-foreground text-xs">
                      <ArrowRight className="w-3 h-3 text-muted-foreground" />
                      <span>
                        {rule.action === 'apply_folder' && `Move to ${rule.actionTarget}`}
                        {rule.action === 'star' && 'Star message'}
                        {rule.action === 'mark_read' && 'Mark as read'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center space-x-2">
                    <Switch
                      aria-label={`Enable rule ${rule.name}`}
                      checked={rule.is_active}
                      disabled={isSavingRule}
                      onCheckedChange={(checked) => handleToggleRule(rule.id, checked)}
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isSavingRule}
                      onClick={() => handleEditRule(rule)}
                      className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground hover:bg-muted"
                      aria-label={`Edit rule ${rule.name}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isSavingRule}
                      onClick={() => handleDeleteRule(rule.id)}
                      className="h-8 w-8 p-0 text-muted-foreground hover:text-status-error hover:bg-status-error-surface"
                      aria-label={`Delete rule ${rule.name}`}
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
        <div className="px-5 sm:px-6 py-4 border-t border-border bg-card flex items-center justify-end text-xs shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="h-control px-4 text-xs font-medium border-border bg-card text-foreground hover:bg-muted"
          >
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
