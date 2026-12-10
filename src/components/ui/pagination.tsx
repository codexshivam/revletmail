import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './button';

interface Props {
  label: string;
  summary: string;
  loading?: boolean;
  canGoBack: boolean;
  canGoNext: boolean;
  onBack: () => void;
  onNext: () => void;
  className?: string;
}

export function Pagination({ label, summary, loading, canGoBack, canGoNext, onBack, onNext, className }: Props) {
  return (
    <nav aria-label={label} aria-busy={loading} className={className}>
      <span aria-live="polite" className="text-xs font-medium tabular-nums text-muted-foreground">{summary}</span>
      <div className="flex items-center gap-1">
        <Button size="icon-sm" variant="ghost" type="button" aria-label="Previous page" disabled={loading || !canGoBack} onClick={onBack}>
          <ChevronLeft aria-hidden="true" />
        </Button>
        <Button size="icon-sm" variant="ghost" type="button" aria-label="Next page" disabled={loading || !canGoNext} onClick={onNext}>
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
