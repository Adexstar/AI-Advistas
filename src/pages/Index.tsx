import { useEffect, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { PLAN_CARDS } from "@/services/billing/planCards";
import { ALLOWANCES, IMAGE_CREDITS } from "@/services/billing/lockedPlan";
import Navigation from "@/components/Navigation";
import { RouteLoadingScreen } from "@/components/ui/loading";
import Footer from "@/components/Footer";
import { Check, Clock, ImageIcon, LayoutTemplate, Pause } from "lucide-react";
import { cn } from "@/lib/utils";

const PAGE_TITLE = "AdVista — Create, edit, and run ad campaigns";
const PAGE_DESCRIPTION = "Create ad images and short videos, refine them in the editor, and keep the campaign in one place. Launching to a social network is coming soon. Start free with 100 credits.";

/**
 * Real screenshots replace these labelled previews.
 * Set a public path, for example "/screenshots/create-image.png".
 */
const SCREENSHOTS: {
  hero: string | null;
  create: string | null;
  edit: string | null;
  launch: string | null;
  run: string | null;
} = {
  hero: null,
  create: null,
  edit: null,
  launch: null,
  run: null,
};

const typicalImageCredits = IMAGE_CREDITS.flux;
const typicalImageLine = typicalImageCredits === 1
  ? "A typical image uses 1 credit."
  : `A typical image uses ${typicalImageCredits} credits.`;

const proofPoints = [
  {
    title: "Create the ad",
    detail: `Image from text, video from a photo, copy without credits. ${typicalImageLine}`,
  },
  {
    title: "Edit it",
    detail: "Visual editor, AI Studio, and a template library.",
  },
  {
    title: "Run it",
    detail: "Pause, duplicate, status, and suggestions from your own numbers.",
  },
] as const;

const features = [
  {
    key: "create" as const,
    title: "Create",
    soon: false,
    description: `Make an image from a description, or a short video from a photo. Write the headline and body without using credits. You choose Good, Better or Best. There is no text-to-video. A typical image costs ${typicalImageCredits === 1 ? "1 credit" : `${typicalImageCredits} credits`}.`,
    alt: "Creating an image from a description, a short video from a photo, and ad copy.",
    icon: ImageIcon,
  },
  {
    key: "edit" as const,
    title: "Edit",
    soon: false,
    description: "Open the result in the visual editor, including AI Studio, or start from a template. Adjust the layout and the words, then keep the creative on the campaign.",
    alt: "The visual editor, a template, and the creative kept on its campaign.",
    icon: LayoutTemplate,
  },
  {
    key: "launch" as const,
    title: "Launch",
    soon: true,
    description: "You can save a publishing job on the campaign. AdVista does not send the ad to a social network yet, and there is no sign-in to an ad account.",
    alt: "A publishing job saved on a campaign. Sending the ad is coming soon.",
    icon: Clock,
  },
  {
    key: "run" as const,
    title: "Run and improve",
    soon: false,
    description: "Pause a campaign, duplicate it, or change its status. Read the analytics stored on it. The AI Assistant suggests a next step from those numbers and the choices you have already made. Accepting a suggestion does not change the campaign. Keep files in the media library.",
    alt: "Campaign status, stored analytics, and an AI Assistant suggestion.",
    icon: Pause,
  },
] as const;

const workflowSteps = [
  {
    title: "Create the ad",
    description: "Describe an image, or add a photo for a short video. Write the headline and body. Ad copy does not use credits. Text alone cannot make a video.",
  },
  {
    title: "Refine it in the editor",
    description: "Open the visual editor, including AI Studio, or start from a template. Keep the creative on the campaign.",
  },
  {
    title: "Run the campaign",
    description: "Pause it, duplicate it, or change its status. Read the analytics stored on it. The AI Assistant suggests a next step from those numbers and the choices you have already made.",
  },
  {
    title: "Launch is coming soon",
    description: "You can save a publishing job on the campaign. AdVista does not send the ad to a social network yet.",
  },
] as const;

const sectionClass = "scroll-mt-[calc(5.25rem+env(safe-area-inset-top))] py-16 md:py-24";

function PreviewSlot({
  src,
  alt,
  children,
  className,
}: {
  src: string | null;
  alt: string;
  children: ReactNode;
  className?: string;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={alt}
        className={cn("aspect-video w-full rounded-2xl border border-border bg-card object-cover", className)}
      />
    );
  }

  return (
    <div className={cn("rounded-2xl border border-border bg-secondary/70", className)} aria-hidden="true">
      <p className="px-4 pt-3 text-xs font-medium text-muted-foreground">Product preview</p>
      <div className="p-4 pt-3">{children}</div>
    </div>
  );
}

function QualityChips() {
  return (
    <div className="flex flex-wrap gap-2">
      <span className="rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">Good</span>
      <span className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground">Better</span>
      <span className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground">Best</span>
    </div>
  );
}

function HeroPreview() {
  return (
    <PreviewSlot
      src={SCREENSHOTS.hero}
      alt="Product preview of creating an ad, editing it, and keeping the campaign in one place."
      className="landing-rise bg-card p-1 shadow-soft"
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-foreground">Create</p>
          <p className="text-xs text-muted-foreground">You choose the quality</p>
        </div>
        <div className="grid grid-cols-3 rounded-full bg-background p-1 text-center text-sm">
          <span className="rounded-full bg-card py-1.5 font-medium text-foreground shadow-sm">Image</span>
          <span className="py-1.5 text-muted-foreground">Video</span>
          <span className="py-1.5 text-muted-foreground">Ad copy</span>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <div className="hidden min-h-36 items-center justify-center rounded-2xl border border-dashed border-border bg-background px-4 text-center text-sm text-muted-foreground sm:flex">
            Image appears here
          </div>
          <div className="space-y-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Prompt</p>
              <p className="mt-1 rounded-xl border border-border bg-background px-3 py-3 text-sm text-muted-foreground">
                Describe the image
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Quality</p>
              <div className="mt-2">
                <QualityChips />
              </div>
            </div>
          </div>
        </div>
        <div className="grid gap-2 border-t border-border pt-3 text-sm leading-6 text-muted-foreground sm:grid-cols-2">
          <p>{typicalImageLine}</p>
          <p>Video needs a photo. Ad copy is free.</p>
          <p>Editor, template, or campaign.</p>
          <p>Launch to a network: coming soon.</p>
        </div>
      </div>
    </PreviewSlot>
  );
}

function FeaturePreview({ featureKey }: { featureKey: (typeof features)[number]["key"] }) {
  if (featureKey === "create") {
    return (
      <div className="space-y-3">
        <p className="rounded-xl border border-border bg-card px-3 py-3 text-sm text-muted-foreground">Describe the image, or add a photo</p>
        <QualityChips />
        <p className="text-xs text-muted-foreground">There is no text-to-video. Ad copy does not use credits.</p>
      </div>
    );
  }
  if (featureKey === "edit") {
    return (
      <div className="space-y-2">
        <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium text-foreground">Visual editor</p>
        <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">Template, then the campaign</p>
        <p className="text-xs text-muted-foreground">AI Studio sits in the editor.</p>
      </div>
    );
  }
  if (featureKey === "launch") {
    return (
      <div className="space-y-2">
        <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium text-foreground">Publishing job</p>
        <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">Saved on the campaign</p>
        <p className="text-xs font-medium text-foreground">Coming soon. Not sent.</p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium text-foreground">Pause, duplicate, status</p>
      <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">Analytics stored on the campaign</p>
      <p className="text-xs text-muted-foreground">AI Assistant suggestion. Media library.</p>
    </div>
  );
}

const Index = () => {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const signedIn = Boolean(user) && !loading;
  const freeCredits = ALLOWANCES.free.month.toLocaleString("en-GB");

  const handlePrimaryAction = () => {
    navigate(signedIn ? "/create" : "/auth");
  };

  const planLabel = (planKey: string, name: string) => {
    if (signedIn) return "Open workspace";
    if (planKey === "free") return "Start free";
    return `Choose ${name}`;
  };

  useEffect(() => {
    if (!loading && user) {
      navigate("/create");
    }
  }, [user, loading, navigate]);

  useEffect(() => {
    const root = document.documentElement;
    const previousPadding = root.style.scrollPaddingTop;
    const previousScheme = root.style.colorScheme;
    root.style.scrollPaddingTop = "calc(5.25rem + env(safe-area-inset-top))";
    root.style.colorScheme = "light";
    document.title = PAGE_TITLE;
    const description = document.querySelector('meta[name="description"]');
    const previousDescription = description?.getAttribute("content");
    description?.setAttribute("content", PAGE_DESCRIPTION);
    return () => {
      root.style.scrollPaddingTop = previousPadding;
      root.style.colorScheme = previousScheme;
      if (previousDescription) description?.setAttribute("content", previousDescription);
    };
  }, []);

  if (loading) return <RouteLoadingScreen />;

  return (
    <div className="landing-shell min-h-screen">
      <Navigation />

      <main id="main">
        <section className="relative pb-16 pt-[calc(7.5rem+env(safe-area-inset-top))] md:pb-24">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[32rem] bg-[radial-gradient(ellipse_at_top,hsl(250_89%_65%/0.16),transparent_62%)]"
          />
          <div className="page-container relative grid items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(20rem,0.95fr)] lg:gap-16">
            <div className="landing-rise max-w-2xl">
              <p className="text-sm font-medium text-accent-foreground">Create, edit, and run the campaign</p>
              <h1 className="mt-4 text-4xl font-semibold leading-[1.1] tracking-tight text-foreground sm:text-5xl lg:text-6xl">
                Create, edit, and run ad campaigns in one place.
              </h1>
              <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground md:text-lg">
                Make an image from a description, or a short video from a photo, and write the ad copy without using credits. Refine it in the visual editor, or start from a template, and keep it on a campaign you can pause, duplicate, and check. Sending the finished ad to a social network is coming soon.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button size="lg" className="rounded-full px-7" onClick={handlePrimaryAction}>
                  {signedIn ? "Open workspace" : "Start free"}
                </Button>
                <a
                  href="#pricing"
                  className={cn(buttonVariants({ variant: "outline", size: "lg" }), "rounded-full px-7")}
                >
                  See plans
                </a>
              </div>
              <ul className="mt-10 grid gap-6 border-t border-border pt-6 sm:grid-cols-3">
                {proofPoints.map((point) => (
                  <li key={point.title}>
                    <p className="text-sm font-semibold text-foreground">{point.title}</p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">{point.detail}</p>
                  </li>
                ))}
              </ul>
            </div>
            <HeroPreview />
          </div>
        </section>

        <section id="features" className={`${sectionClass} border-y border-border bg-card`}>
          <div className="page-container">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-accent-foreground">What you can do</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground md:text-4xl">
                Create, edit, launch, and improve.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground md:text-lg">
                Four parts of the same workspace. Launch is marked Coming soon, because sending an ad to a network is not connected yet. You choose Good, Better or Best. You never have to pick a model.
              </p>
            </div>
            <div className="mt-10 grid gap-6 md:grid-cols-2">
              {features.map((feature) => {
                const Icon = feature.icon;
                return (
                  <article key={feature.key} className="flex flex-col rounded-3xl border border-border bg-background p-5 sm:p-6">
                    <PreviewSlot src={SCREENSHOTS[feature.key]} alt={feature.alt}>
                      <FeaturePreview featureKey={feature.key} />
                    </PreviewSlot>
                    <div className="mt-5 flex items-start gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div>
                        <h3 className="text-xl font-semibold text-foreground">{feature.title}</h3>
                        {feature.soon ? (
                          <p className="mt-2 inline-flex rounded-full bg-secondary px-3 py-1 text-xs font-medium text-foreground">Coming soon</p>
                        ) : null}
                        <p className="mt-2 text-base leading-relaxed text-muted-foreground">{feature.description}</p>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="workflow" className={sectionClass}>
          <div className="page-container grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16">
            <div className="max-w-xl">
              <p className="text-sm font-medium text-accent-foreground">How it works</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground md:text-4xl">
                From an idea to a campaign you can keep.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground md:text-lg">
                You can try the flow on the free plan. No paid plan is required to look around. The last step is not live yet.
              </p>
            </div>
            <ol className="space-y-6">
              {workflowSteps.map((step, index) => (
                <li key={step.title} className="flex gap-4 rounded-3xl border border-border bg-card p-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="text-xl font-semibold text-foreground">{step.title}</h3>
                    <p className="mt-2 text-base leading-relaxed text-muted-foreground">{step.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="pricing" className={`${sectionClass} border-y border-border bg-card`}>
          <div className="page-container">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-accent-foreground">Pricing</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground md:text-4xl">
                Simple plans, with credits you can see.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground md:text-lg">
                Every plan has a monthly credit allowance and a daily cap. Images and videos share the same credits. Ad copy is always free. Video is charged per second, and quality is Good, Better or Best.
              </p>
            </div>
            <div className="mt-10 grid gap-6 lg:grid-cols-3">
              {PLAN_CARDS.map((plan) => (
                <article
                  key={plan.planKey}
                  className={cn(
                    "flex h-full flex-col rounded-3xl border bg-background p-6",
                    plan.popular ? "border-primary shadow-soft" : "border-border",
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-xl font-semibold text-foreground">{plan.name}</h3>
                    {plan.popular && (
                      <span className="rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className="mt-4 flex items-end gap-1 text-foreground">
                    <span className="text-4xl font-semibold tracking-tight">{plan.priceLabel}</span>
                    <span className="pb-1 text-sm text-muted-foreground">/ month</span>
                  </p>
                  <p className="mt-3 text-sm leading-6 text-muted-foreground">{plan.description}</p>
                  <ul className="mt-6 flex-1 space-y-3">
                    {plan.features.map((feature, index) => (
                      <li key={feature} className={cn("flex items-start gap-3 text-sm leading-6 text-foreground", index < 2 && "font-medium")}>
                        <Check className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                  <Button
                    className="mt-6 w-full rounded-full"
                    variant={plan.popular ? "default" : "outline"}
                    onClick={handlePrimaryAction}
                  >
                    {planLabel(plan.planKey, plan.name)}
                  </Button>
                </article>
              ))}
            </div>
            <p className="mt-8 max-w-3xl text-sm leading-6 text-muted-foreground">
              Credits are a shared pool. The image and video numbers above are examples, not separate allowances. {typicalImageLine} A video needs a photo and is charged per second. Best is available on Pro.
            </p>
          </div>
        </section>

        <section className={sectionClass}>
          <div className="page-container">
            <div className="max-w-2xl">
              <h2 className="text-3xl font-semibold tracking-tight text-foreground md:text-4xl">
                Start with {freeCredits} free credits.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground md:text-lg">
                Make a first image or a short Good video, write the copy, open it in the editor, and keep it on a campaign.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button size="lg" className="rounded-full px-7" onClick={handlePrimaryAction}>
                  {signedIn ? "Open workspace" : "Start free"}
                </Button>
                <a
                  href="#pricing"
                  className={cn(buttonVariants({ variant: "outline", size: "lg" }), "rounded-full px-7")}
                >
                  See plans
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default Index;
