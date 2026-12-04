import { BrandMark } from "@/components/brand/BrandMark";

/** Full-screen hold for auth and lazy routes. The mark draws in, then a light sweep repeats. */
export function RouteLoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background" role="status" aria-live="polite" data-loading="route">
      <div className="flex flex-col items-center gap-4">
        <div className="adv-mark-stage">
          <span className="adv-mark-glow" />
          <div className="adv-mark-reveal">
            <BrandMark size={64} alt="" />
            <span className="adv-mark-sheen" />
            <span className="adv-mark-star">
              <svg viewBox="0 0 24 24" focusable="false" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M12 1.1 13.8 10.2 22.9 12 13.8 13.8 12 22.9 10.2 13.8 1.1 12 10.2 10.2Z"
                />
              </svg>
            </span>
          </div>
        </div>
        <p className="adv-mark-label text-sm text-muted-foreground">Opening AdVista</p>
      </div>
    </div>
  );
}
