'use client';

import { useId, useState, type Ref } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

export interface MailSearchOptionsValues {
  from: string;
  to: string;
  subject: string;
  words: string;
  excludedWords: string;
  sizeOperator: 'greater' | 'less';
  size: string;
  sizeUnit: 'MB' | 'KB' | 'Bytes';
  dateWindow: string;
  date: string;
  folder: string;
  attachment: boolean;
}

const folders = [
  ['all', 'All Mail'], ['inbox', 'Inbox'], ['starred', 'Starred'], ['snoozed', 'Snoozed'],
  ['sent', 'Sent Mail'], ['drafts', 'Drafts'], ['archive', 'Archive'], ['spam', 'Spam'], ['trash', 'Trash'],
];
const dateWindows = ['1 day', '3 days', '1 week', '2 weeks', '1 month', '2 months', '6 months', '1 year'];
const selectClass = 'h-control min-w-0 rounded-control border border-input bg-background px-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

interface Props {
  values: MailSearchOptionsValues;
  onChange: <K extends keyof MailSearchOptionsValues>(field: K, value: MailSearchOptionsValues[K]) => void;
  containerRef: Ref<HTMLDivElement>;
  onClose: () => void;
  onSearch: () => void;
  onClear: () => void;
  onCreateFilter: () => void;
}

export function MailSearchOptions({ values, onChange, containerRef, onClose, onSearch, onClear, onCreateFilter }: Props) {
  const id = useId();
  const [expanded, setExpanded] = useState(Boolean(values.excludedWords || values.size || values.date || values.folder !== 'all'));

  return (
    <div ref={containerRef} onKeyDown={event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }} className="absolute inset-x-2 top-full z-50 mt-2 max-h-[min(68dvh,36rem)] overflow-auto overscroll-contain rounded-panel border border-border bg-popover p-4 shadow-lg md:inset-x-0">
      <form aria-label="Search options" className="space-y-4" onSubmit={event => {
        event.preventDefault();
        onSearch();
      }}>
        <div className="grid gap-2 sm:grid-cols-2">
          {([
            ['from', 'From'], ['to', 'To'], ['subject', 'Subject'], ['words', 'Has the words'],
          ] as const).map(([field, label]) => (
            <Field key={field} id={`${id}-${field}`} label={label}>
              {props => <Input {...props} value={values[field]} onChange={event => onChange(field, event.target.value)} />}
            </Field>
          ))}
        </div>
        <label className="flex min-h-8 items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-primary" checked={values.attachment} onChange={event => onChange('attachment', event.target.checked)} />
          Has attachment
        </label>
        <Button type="button" variant="ghost" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}>
          <ChevronDown className={expanded ? 'rotate-180' : undefined} aria-hidden="true" /> More filters
        </Button>
        <div id={id} hidden={!expanded} className="space-y-4 border-t border-border pt-4">
          <label className="grid gap-2 text-sm font-medium">
            Exclude words
            <Input value={values.excludedWords} onChange={event => onChange('excludedWords', event.target.value)} />
          </label>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Message size</legend>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
              <select aria-label="Size comparison" className={selectClass} value={values.sizeOperator} onChange={event => onChange('sizeOperator', event.target.value === 'less' ? 'less' : 'greater')}>
                <option value="greater">Greater than</option><option value="less">Less than</option>
              </select>
              <Input aria-label="Message size" type="number" step="any" value={values.size} onChange={event => onChange('size', event.target.value)} />
              <select aria-label="Size unit" className={selectClass} value={values.sizeUnit} onChange={event => {
                const unit = event.target.value;
                if (unit === 'MB' || unit === 'KB' || unit === 'Bytes') onChange('sizeUnit', unit);
              }}>
                <option>MB</option><option>KB</option><option>Bytes</option>
              </select>
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Date range</legend>
            <div className="grid grid-cols-2 gap-2">
              <select aria-label="Date window" className={selectClass} value={values.dateWindow} onChange={event => onChange('dateWindow', event.target.value)}>
                {dateWindows.map(window => <option key={window}>{window}</option>)}
              </select>
              <Input aria-label="Reference date" type="date" value={values.date} onChange={event => onChange('date', event.target.value)} />
            </div>
          </fieldset>
          <label className="grid gap-2 text-sm font-medium">
            Search in
            <select className={selectClass} value={values.folder} onChange={event => onChange('folder', event.target.value)}>
              {folders.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="ghost" className="mr-auto" onClick={onClear}>Clear</Button>
          <Button type="button" variant="outline" onClick={onCreateFilter}>Create filter</Button>
          <Button type="submit">Search</Button>
        </div>
      </form>
    </div>
  );
}
