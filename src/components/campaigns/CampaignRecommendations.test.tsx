import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/integrations/supabase/types";
import type { CampaignTrackRecord } from "@/services/ai/suggestionLearning";

const decisionMocks = vi.hoisted(() => ({
  list: vi.fn(),
  record: vi.fn(),
  resolve: vi.fn(),
}));
const learningMocks = vi.hoisted(() => ({
  getTrackRecord: vi.fn(),
  recordEvent: vi.fn(),
}));
const supabaseMocks = vi.hoisted(() => ({
  from: vi.fn(),
  writes: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "user-1" }, session: null, loading: false, signOut: async () => {} }),
}));

vi.mock("@/services/ai/DecisionService", () => ({
  DecisionService: decisionMocks,
}));

vi.mock("@/services/ai/LearningService", () => ({
  LearningService: learningMocks,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: supabaseMocks.from },
}));

import { CampaignRecommendations } from "./CampaignRecommendations";

type CampaignRow = Database["public"]["Tables"]["campaigns"]["Row"];

function campaign(patch: Partial<CampaignRow> = {}): CampaignRow {
  return {
    archived: false,
    budget: 100,
    clicks: 40,
    conversions: 2,
    created_at: "2026-01-01T00:00:00Z",
    ctr: 1,
    end_date: null,
    id: "launch",
    impressions: 1000,
    name: "Launch",
    objective: "Awareness",
    platform: "Facebook",
    reach: 800,
    revenue: 40,
    roas: 0.4,
    settings: {},
    spend: 40,
    start_date: null,
    status: "active",
    target_audience: {},
    updated_at: "2026-02-01T00:00:00Z",
    user_id: "user-1",
    ...patch,
  } as CampaignRow;
}

function track(patch: Partial<CampaignTrackRecord>): CampaignTrackRecord {
  return {
    id: "launch",
    name: "Launch",
    objective: "Awareness",
    platform: "Facebook",
    ctr: 1,
    roas: 0.4,
    budget: 100,
    spend: 40,
    revenue: 40,
    budgetEfficiency: 0.4,
    creativeStyle: "static",
    ...patch,
  };
}

const initialTrack = [
  track({
    id: "glow",
    name: "Glow",
    objective: "Conversions",
    platform: "Instagram",
    ctr: 4.25,
    roas: 3,
    budget: 100,
    spend: 80,
    revenue: 250,
    budgetEfficiency: 2.5,
    creativeStyle: "story",
  }),
  track({ id: "launch", creativeStyle: "static" }),
];

const hiddenFormat = [
  { id: "d1", status: "rejected", action: "format:facebook", category: null, metadata: { angle: "format:facebook" }, campaign_id: "launch" },
  { id: "d2", status: "dismissed", action: "format:facebook", category: null, metadata: { angle: "format:facebook" }, campaign_id: "launch" },
];

function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function renderTab(row: CampaignRow = campaign()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CampaignRecommendations campaign={row} />
    </QueryClientProvider>,
  );
}

async function card(title: string) {
  const heading = await screen.findByRole("heading", { name: title });
  const article = heading.closest("article");
  if (!article) throw new Error(`No card for ${title}`);
  return article;
}

describe("campaign AI Assistant suggestions", () => {
  beforeEach(() => {
    decisionMocks.list.mockReset();
    decisionMocks.record.mockReset();
    decisionMocks.resolve.mockReset();
    learningMocks.getTrackRecord.mockReset();
    learningMocks.recordEvent.mockReset();
    supabaseMocks.from.mockReset();
    supabaseMocks.writes.mockReset();
    decisionMocks.list.mockResolvedValue(hiddenFormat);
    decisionMocks.record.mockImplementation(async (_userId: string, input: { action: string }) => ({
      id: `dec-${input.action}`,
      status: "pending",
      user_id: "user-1",
      ...input,
    }));
    decisionMocks.resolve.mockResolvedValue(undefined);
    learningMocks.getTrackRecord.mockResolvedValue(initialTrack);
    learningMocks.recordEvent.mockResolvedValue("evt-1");
    supabaseMocks.from.mockImplementation((table: string) => {
      const api = {
        select: () => api,
        eq: () => api,
        order: () => api,
        limit: () => api,
        single: () => Promise.resolve({ data: campaign(), error: null }),
        update: (...args: unknown[]) => {
          supabaseMocks.writes("update", table, args);
          return api;
        },
        insert: (...args: unknown[]) => {
          supabaseMocks.writes("insert", table, args);
          return api;
        },
      };
      return api;
    });
  });

  it("renders suggestions from campaign metrics and decision history", async () => {
    renderTab();

    expect(await screen.findByRole("heading", { name: "Lean on story" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Put more behind Conversions" })).toBeInTheDocument();
    expect(screen.getByText(/1\.00% CTR · 0\.40x ROAS · 0\.40x return on budget/)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ease off Facebook" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Lean on story" })).toHaveLength(1);
    expect(decisionMocks.list).toHaveBeenCalledWith("user-1", { limit: 80 });
  });

  it("records Accept and Apply through DecisionService without changing the campaign", async () => {
    renderTab();
    fireEvent.click(within(await card("Lean on story")).getByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(decisionMocks.record).toHaveBeenCalledWith("user-1", expect.objectContaining({
        action: "style:story",
        campaign_id: "launch",
        trigger_source: "learning",
      }));
      expect(decisionMocks.resolve).toHaveBeenCalledWith("dec-style:story", "accepted");
    });

    fireEvent.click(within(await card("Put more behind Conversions")).getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      expect(decisionMocks.record).toHaveBeenCalledWith("user-1", expect.objectContaining({
        action: "scale:conversions",
        campaign_id: "launch",
      }));
      expect(decisionMocks.resolve).toHaveBeenCalledWith("dec-scale:conversions", "applied");
    });

    expect(supabaseMocks.writes).not.toHaveBeenCalled();
    expect(supabaseMocks.from).not.toHaveBeenCalled();
  });

  it("refreshes from the latest metrics and history, showing the loader first", async () => {
    const decisions = defer<typeof hiddenFormat>();
    const history = defer<CampaignTrackRecord[]>();
    const row = defer<{ data: CampaignRow; error: null }>();
    let pass = 0;
    decisionMocks.list.mockImplementation(() => {
      pass += 1;
      return pass === 1 ? Promise.resolve(hiddenFormat) : decisions.promise;
    });
    let trackPass = 0;
    learningMocks.getTrackRecord.mockImplementation(() => {
      trackPass += 1;
      return trackPass === 1 ? Promise.resolve(initialTrack) : history.promise;
    });
    supabaseMocks.from.mockImplementation(() => {
      const api = {
        select: () => api,
        eq: () => api,
        single: () => row.promise,
        update: () => {
          supabaseMocks.writes("update");
          return api;
        },
        insert: () => {
          supabaseMocks.writes("insert");
          return api;
        },
      };
      return api;
    });

    renderTab();
    expect(await screen.findByRole("heading", { name: "Lean on story" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Refresh suggestions" }));
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing suggestions");
    expect(screen.queryByRole("heading", { name: "Lean on story" })).not.toBeInTheDocument();

    decisions.resolve(hiddenFormat);
    history.resolve([
      track({
        id: "peak",
        name: "Peak",
        objective: "Awareness",
        ctr: 6.5,
        roas: 1.2,
        budget: 80,
        spend: 40,
        revenue: 90,
        budgetEfficiency: 1.125,
        creativeStyle: "carousel",
      }),
      track({
        id: "launch",
        objective: "Conversions",
        ctr: 5.5,
        roas: 4,
        budget: 120,
        spend: 40,
        revenue: 480,
        budgetEfficiency: 4,
        creativeStyle: "story",
      }),
    ]);
    row.resolve({
      data: campaign({
        ctr: 5.5,
        roas: 4,
        budget: 120,
        spend: 40,
        revenue: 480,
        objective: "Conversions",
        updated_at: "2026-03-01T00:00:00Z",
      }),
      error: null,
    });

    expect(await screen.findByRole("heading", { name: "Lean on carousel" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Lean on story" })).not.toBeInTheDocument();
    expect(screen.getByText(/5\.50% CTR · 4\.00x ROAS · 4\.00x return on budget/)).toBeInTheDocument();
    expect(decisionMocks.list.mock.calls.length).toBeGreaterThan(1);
    expect(learningMocks.getTrackRecord.mock.calls.length).toBeGreaterThan(1);
    expect(supabaseMocks.writes).not.toHaveBeenCalled();
  });

  it("shows a calm empty state when nothing can be suggested", async () => {
    decisionMocks.list.mockResolvedValue([]);
    learningMocks.getTrackRecord.mockResolvedValue([]);
    renderTab(campaign({
      ctr: 0,
      roas: 0,
      revenue: 0,
      budget: 0,
      spend: 0,
      objective: "",
      platform: null,
    }));

    expect(await screen.findByText("No suggestions yet")).toBeInTheDocument();
    expect(screen.getByText("Nothing to suggest from the latest results and past choices.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Lean on|Put more|Ease off/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a plain error when suggestions cannot be loaded", async () => {
    decisionMocks.list.mockRejectedValue(new Error("network down"));
    learningMocks.getTrackRecord.mockResolvedValue([]);
    renderTab();

    expect(await screen.findByRole("alert")).toHaveTextContent("Suggestions could not be loaded.");
    expect(screen.queryByText("No suggestions yet")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Lean on story" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh suggestions" })).toBeEnabled();
  });
});
