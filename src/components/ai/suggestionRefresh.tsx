import { useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { LearnedSuggestionList } from "@/components/ai/LearnedSuggestionList";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import type { LearnedSuggestion } from "@/services/ai/suggestionLearning";
import type { SuggestionStatus } from "@/services/ai/resolveSuggestion";

export const SUGGESTIONS_LOAD_ERROR = "Suggestions could not be loaded.";
export const SUGGESTIONS_EMPTY_LABEL = "Nothing to suggest from the latest results and past choices.";

export function historyReadFailed(results: Array<{ isError: boolean }>) {
  return results.some((result) => result.isError);
}

export function useSuggestionRefresh(reload: () => Promise<void>) {
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const refresh = async () => {
    setRefreshing(true);
    setRefreshError(null);
    try {
      await reloadRef.current();
    } catch {
      setRefreshError(SUGGESTIONS_LOAD_ERROR);
    } finally {
      setRefreshing(false);
    }
  };

  return { refreshing, refreshError, refresh };
}

export function RefreshSuggestionsButton({
  busy,
  onRefresh,
  className,
}: {
  busy: boolean;
  onRefresh: () => void;
  className?: string;
}) {
  return (
    <Button type="button" variant="outline" size="sm" className={cn("h-8 shrink-0 text-xs", className)} disabled={busy} onClick={onRefresh}>
      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
      Refresh suggestions
    </Button>
  );
}

export function SuggestionListSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-live="polite" data-loading="suggestions">
      <p className="sr-only">Refreshing suggestions</p>
      {[0, 1].map((item) => (
        <div key={item} className="rounded-xl border border-border/70 bg-card p-3">
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="mt-2 h-3 w-full" />
          <Skeleton className="mt-2 h-3 w-4/5" />
          <div className="mt-3 flex gap-2">
            <Skeleton className="h-7 w-16 rounded-lg" />
            <Skeleton className="h-7 w-16 rounded-lg" />
            <Skeleton className="h-7 w-16 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SuggestionResults({
  busy,
  failed,
  suggestions,
  onAction,
  pendingId,
  emptyLabel = SUGGESTIONS_EMPTY_LABEL,
}: {
  busy: boolean;
  failed: boolean;
  suggestions: LearnedSuggestion[];
  onAction: (suggestion: LearnedSuggestion, status: SuggestionStatus) => Promise<void> | void;
  pendingId?: string | null;
  emptyLabel?: string;
}) {
  if (busy) return <SuggestionListSkeleton />;
  if (failed) return <p role="alert" className="text-sm text-destructive">{SUGGESTIONS_LOAD_ERROR}</p>;
  return (
    <LearnedSuggestionList
      suggestions={suggestions}
      onAction={onAction}
      pendingId={pendingId}
      emptyLabel={emptyLabel}
    />
  );
}
