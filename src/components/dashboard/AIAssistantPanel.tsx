import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import {
  historyReadFailed,
  RefreshSuggestionsButton,
  SUGGESTIONS_LOAD_ERROR,
  SuggestionResults,
  useSuggestionRefresh,
} from "@/components/ai/suggestionRefresh";
import { useLearnedSuggestions } from "@/hooks/useLearnedSuggestions";
import type { LearnedSuggestion } from "@/services/ai/suggestionLearning";
import type { SuggestionStatus } from "@/services/ai/resolveSuggestion";
import { useToast } from "@/hooks/use-toast";

export const AIAssistantPanel = () => {
  const { toast } = useToast();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const learned = useLearnedSuggestions(null);
  const { refreshing, refreshError, refresh } = useSuggestionRefresh(async () => {
    const history = await learned.refetch();
    if (historyReadFailed(history)) throw new Error(SUGGESTIONS_LOAD_ERROR);
  });
  const busy = refreshing || learned.isLoading;
  const failed = !busy && Boolean(refreshError || learned.isError);

  const act = async (suggestion: LearnedSuggestion, status: SuggestionStatus) => {
    const key = suggestion.decisionId ?? suggestion.angle;
    setPendingId(key);
    try {
      await learned.resolve(suggestion, status);
      toast({
        title: status === "applied" ? "Choice recorded" : status === "accepted" ? "Accepted" : status === "rejected" ? "Rejected" : "Dismissed",
        description: "The campaign itself was not changed.",
      });
    } catch (error) {
      toast({ title: "Could not record that choice", description: error instanceof Error ? error.message : undefined, variant: "destructive" });
    } finally {
      setPendingId(null);
    }
  };

  return (
    <Card className="rounded-2xl border-border/60 bg-card shadow-sm">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold">AI Assistant</p>
              <p className="text-[11px] text-muted-foreground">Weighted by the choices you have already made</p>
            </div>
          </div>
          <RefreshSuggestionsButton busy={busy} onRefresh={() => void refresh()} className="ml-auto" />
        </div>

        <SuggestionResults
          busy={busy}
          failed={failed}
          suggestions={learned.suggestions}
          onAction={act}
          pendingId={pendingId}
        />
      </CardContent>
    </Card>
  );
};

export default AIAssistantPanel;
