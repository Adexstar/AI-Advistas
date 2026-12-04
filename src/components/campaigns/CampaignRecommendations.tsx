import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import {
  historyReadFailed,
  RefreshSuggestionsButton,
  SUGGESTIONS_LOAD_ERROR,
  SuggestionResults,
  useSuggestionRefresh,
} from "@/components/ai/suggestionRefresh";
import { useLearnedSuggestions } from "@/hooks/useLearnedSuggestions";
import { supabase } from "@/integrations/supabase/client";
import { budgetEfficiency, type CampaignTrackRecord, type LearnedSuggestion } from "@/services/ai/suggestionLearning";
import type { SuggestionStatus } from "@/services/ai/resolveSuggestion";
import type { Database } from "@/integrations/supabase/types";
import { toast } from "sonner";

type CampaignRow = Database["public"]["Tables"]["campaigns"]["Row"];

export function suggestionsForCampaign(suggestions: LearnedSuggestion[], campaignId: string) {
  return suggestions.filter((item) => !item.campaignId || item.campaignId === campaignId);
}

async function readCampaignRow(id: string): Promise<CampaignRow> {
  const { data, error } = await supabase.from("campaigns").select("*").eq("id", id).single();
  if (error || !data) throw new Error(SUGGESTIONS_LOAD_ERROR);
  return data as CampaignRow;
}

export function CampaignRecommendations({ campaign }: { campaign: CampaignRow }) {
  const qc = useQueryClient();
  const [snapshot, setSnapshot] = useState(campaign);
  const [pendingId, setPendingId] = useState<string | null>(null);

  useEffect(() => {
    setSnapshot(campaign);
  }, [campaign]);

  const focus = useMemo<CampaignTrackRecord>(() => {
    const budget = Number(snapshot.budget) || 0;
    const spend = Number(snapshot.spend) || 0;
    const revenue = Number(snapshot.revenue) || 0;
    return {
      id: snapshot.id,
      name: snapshot.name,
      objective: snapshot.objective ?? "",
      platform: snapshot.platform,
      ctr: Number(snapshot.ctr) || 0,
      roas: Number(snapshot.roas) || 0,
      budget,
      spend,
      revenue,
      budgetEfficiency: budgetEfficiency(budget, spend, revenue),
      creativeStyle: null,
    };
  }, [snapshot]);
  const learned = useLearnedSuggestions(focus);
  const { refreshing, refreshError, refresh } = useSuggestionRefresh(async () => {
    const [row, history] = await Promise.all([
      readCampaignRow(snapshot.id),
      learned.refetch(),
    ]);
    if (historyReadFailed(history)) throw new Error(SUGGESTIONS_LOAD_ERROR);
    qc.setQueryData(["campaign", snapshot.id], row);
    setSnapshot(row);
  });
  const suggestions = suggestionsForCampaign(learned.suggestions, snapshot.id);
  const ctr = Number(snapshot.ctr) || 0;
  const roas = Number(snapshot.roas) || 0;
  const busy = refreshing || learned.isLoading;
  const failed = !busy && Boolean(refreshError || learned.isError);

  const act = async (suggestion: LearnedSuggestion, status: SuggestionStatus) => {
    const key = suggestion.decisionId ?? suggestion.angle;
    setPendingId(key);
    try {
      await learned.resolve(suggestion, status);
      toast.success(status === "dismissed" ? "Recommendation dismissed" : status === "rejected" ? "Recommendation rejected" : "Choice recorded. The campaign is unchanged.");
    } catch {
      toast.error("Could not record that choice");
    } finally {
      setPendingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span>
            Built from this campaign: {ctr.toFixed(2)}% CTR · {roas.toFixed(2)}x ROAS · {focus.budgetEfficiency.toFixed(2)}x return on budget
          </span>
        </div>
        <RefreshSuggestionsButton busy={busy} onRefresh={() => void refresh()} />
      </div>
      <SuggestionResults
        busy={busy}
        failed={failed}
        suggestions={suggestions}
        onAction={act}
        pendingId={pendingId}
      />
    </div>
  );
}
