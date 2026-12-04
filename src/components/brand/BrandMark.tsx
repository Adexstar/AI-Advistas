import { cn } from "@/lib/utils";

/** Transparent crystal mark. The indigo lockup is for light surfaces only. */
export const BRAND_MARK_SRC = "/brand/logo-mark.png";

type BrandMarkProps = {
  /** Rendered edge length in pixels. The file is square, so width and height match. */
  size: number;
  alt?: string;
  className?: string;
};

export function BrandMark({ size, alt = "AdVista", className }: BrandMarkProps) {
  return (
    <img
      src={BRAND_MARK_SRC}
      alt={alt}
      width={size}
      height={size}
      decoding="async"
      className={cn("shrink-0 object-contain", className)}
      style={{ width: size, height: size }}
    />
  );
}
