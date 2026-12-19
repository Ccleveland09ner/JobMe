"use client";

/**
 * Behind every page: the 3D building. Nothing else: without WebGL, or if the
 * scene fails, nothing shows (the pages wait for the building's first frame).
 */

import dynamic from "next/dynamic";
import { Component, type ReactNode } from "react";

import { useBuilding } from "./BuildingProvider";

const BuildingCanvas = dynamic(() => import("./BuildingCanvas"), { ssr: false });

/** A scene that throws (a model that fails to load) takes the canvas down with it, not the page. */
class CanvasErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("[building] the 3D scene failed:", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function BuildingBackdrop() {
  const building = useBuilding();
  // While a document is open in the user's hands, the office behind it goes out of focus.
  const reading = building?.held.phase === "open";

  return (
    <div aria-hidden="true" className="fixed inset-0 z-0">
      {building?.webgl && (
        <div className={`absolute inset-0 transition-[filter] duration-500 ${reading ? "blur-[3px] brightness-90" : ""}`}>
          <CanvasErrorBoundary>
            <BuildingCanvas />
          </CanvasErrorBoundary>
        </div>
      )}
    </div>
  );
}
