import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
const toastMock = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "user-1" }, session: null, loading: false, signOut: async () => {} }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastMock }),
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

import { AIAssistantPanel } from "./AIAssistantPanel";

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

const turnedDownStory = [
  { id: "d1", status: "rejected", action: "style:story", category: null, metadata: { angle: "style:story" } },
  { id: "d2", status: "dismissed", action: "style:story", category: null, metadata: { angle: "style:story" } },
];

function defer<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function renderPanel() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AIAssistantPanel />
    </QueryClientProvider>,
  );
}

async function card(title: string) {
  const heading = await screen.findByRole("heading", { name: title });
  const article = heading.closest("article");
  if (!article) throw new Error(`No card for ${title}`);
  return article;
}

describe("dashboard AI Assistant panel", () => {
  beforeEach(() => {
    decisionMocks.list.mockReset();
    decisionMocks.record.mockReset();
    decisionMocks.resolve.mockReset();
    learningMocks.getTrackRecord.mockReset();
    learningMocks.recordEvent.mockReset();
    supabaseMocks.from.mockReset();
    supabaseMocks.writes.mockReset();
    toastMock.mockReset();
    decisionMocks.list.mockResolvedValue([]);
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
    decisionMocks.list.mockResolvedValue(turnedDownStory);
    renderPanel();

    expect(await screen.findByRole("heading", { name: "Put more behind Conversions" })).toBeInTheDocument();
    expect(screen.getByText("AI Assistant")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Lean on story" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("heading", { name: "Put more behind Conversions" })).toHaveLength(1);
    expect(decisionMocks.list).toHaveBeenCalledWith("user-1", { limit: 80 });
    expect(learningMocks.getTrackRecord).toHaveBeenCalledWith("user-1");
  });

  it("records Accept and Apply through DecisionService without changing a campaign", async () => {
    renderPanel();
    fireEvent.click(within(await card("Lean on story")).getByRole("button", { name: "Accept" }));

    await waitFor(() => {
      expect(decisionMocks.record).toHaveBeenCalledWith("user-1", expect.objectContaining({
        action: "style:story",
        campaign_id: null,
        trigger_source: "learning",
      }));
      expect(decisionMocks.resolve).toHaveBeenCalledWith("dec-style:story", "accepted");
    });

    fireEvent.click(within(await card("Put more behind Conversions")).getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      expect(decisionMocks.record).toHaveBeenCalledWith("user-1", expect.objectContaining({
        action: "scale:conversions",
        campaign_id: null,
      }));
      expect(decisionMocks.resolve).toHaveBeenCalledWith("dec-scale:conversions", "applied");
    });

    expect(supabaseMocks.writes).not.toHaveBeenCalled();
    expect(supabaseMocks.from).not.toHaveBeenCalled();
  });

  it("refreshes from the latest metrics and history, showing the loader first", async () => {
    const decisions = defer<never[]>();
    const history = defer<CampaignTrackRecord[]>();
    let pass = 0;
    decisionMocks.list.mockImplementation(() => {
      pass += 1;
      return pass === 1 ? Promise.resolve([]) : decisions.promise;
    });
    let trackPass = 0;
    learningMocks.getTrackRecord.mockImplementation(() => {
      trackPass += 1;
      return trackPass === 1 ? Promise.resolve(initialTrack) : history.promise;
    });

    renderPanel();
    expect(await screen.findByRole("heading", { name: "Lean on story" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Refresh suggestions" }));
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing suggestions");
    expect(screen.queryByRole("heading", { name: "Lean on story" })).not.toBeInTheDocument();

    decisions.resolve([]);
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

    expect(await screen.findByRole("heading", { name: "Lean on carousel" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Lean on story" })).not.toBeInTheDocument();
    expect(decisionMocks.list.mock.calls.length).toBeGreaterThan(1);
    expect(learningMocks.getTrackRecord.mock.calls.length).toBeGreaterThan(1);
    expect(supabaseMocks.writes).not.toHaveBeenCalled();
    expect(supabaseMocks.from).not.toHaveBeenCalled();
  });

  it("shows a calm empty state when nothing can be suggested", async () => {
    decisionMocks.list.mockResolvedValue([]);
    learningMocks.getTrackRecord.mockResolvedValue([]);
    renderPanel();

    expect(await screen.findByText("No suggestions yet")).toBeInTheDocument();
    expect(screen.getByText("Nothing to suggest from the latest results and past choices.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Lean on|Put more|Ease off/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a plain error when suggestions cannot be loaded", async () => {
    decisionMocks.list.mockRejectedValue(new Error("network down"));
    learningMocks.getTrackRecord.mockResolvedValue([]);
    renderPanel();

    expect(await screen.findByRole("alert")).toHaveTextContent("Suggestions could not be loaded.");
    expect(screen.queryByText("No suggestions yet")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Lean on story" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh suggestions" })).toBeEnabled();
  });
});
