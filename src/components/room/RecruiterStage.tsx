"use client";

/**
 * The recruiter in the room: the 3D interviewer is in the building's shared
 * scene, so this only drives it (its state, mouth and mic) and names its state.
 */

import { useEffect } from "react";

import { useBuilding } from "@/components/building/BuildingProvider";
import type { VisemeWeights } from "@/lib/voice/lipsync";

import { RECRUITER_STATE_TEXT, type MicControl, type RecruiterState } from "./types";

export function RecruiterStage({
  state,
  readMouth,
  readVisemes,
  mic,
}: {
  state: RecruiterState;
  /** Live mouth openness 0..1, or null when no audio signal is available. */
  readMouth?: () => number | null;
  readVisemes?: () => VisemeWeights | null;
  mic?: MicControl;
}) {
  const setSpeaker = useBuilding()?.setSpeaker;
  useEffect(() => {
    setSpeaker?.({ state, readMouth, readVisemes, mic });
  });
  useEffect(() => () => setSpeaker?.({ state: "idle" }), [setSpeaker]);
  return <p className="text-xs text-muted">Interviewer · {RECRUITER_STATE_TEXT[state]}</p>;
}
