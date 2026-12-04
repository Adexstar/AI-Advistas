import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RouteLoadingScreen } from "./RouteLoadingScreen";
import { TableSkeleton } from "./skeletons";

describe("loading primitives", () => {
  it("holds the route with the AdVista mark", () => {
    render(<RouteLoadingScreen />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Opening AdVista");
    const mark = status.querySelector("img");
    expect(mark).toHaveAttribute("src", "/brand/logo-mark.png");
    expect(mark).toHaveAttribute("width", "64");
    expect(mark).toHaveAttribute("height", "64");
    expect(status.querySelector(".adv-mark-stage")).not.toBeNull();
    expect(status.querySelector(".adv-mark-sheen")).not.toBeNull();
    expect(status.querySelector(".adv-shimmer")).toBeNull();
    expect(status).toHaveAttribute("aria-live", "polite");
  });

  it("reserves one cell for every table column", () => {
    const { container } = render(<TableSkeleton rows={2} cols={10} />);
    expect(container.querySelectorAll("thead th")).toHaveLength(10);
    expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  });
});
