"use client";

/**
 * The 3D recruiter (public/models/recruiter.glb) in React; recruiterRig.ts
 * moves it. <RecruiterModel> is the character, in the building's scene.
 */

import { useGLTF } from "@react-three/drei";
import { useFrame, useThree, type ThreeElements } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import type * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

import { studioEnvironment } from "@/components/three/environment";
import { showWhenPrepared } from "@/components/three/prepare";
import { prefersReducedMotion } from "@/lib/frontend/motion";

import { RecruiterRig } from "./recruiterRig";
import type { Look, Speaker } from "./types";

export const RECRUITER_MODEL = "/models/recruiter.glb";

/** Frame rate a character requests while animating (the camera still runs at full rate). */
const MODEL_FPS = 30;

export type RecruiterModelProps = Omit<ThreeElements["group"], "ref"> & {
  /** Read every frame; mutate `.current` to change state without re-rendering. */
  speaker: { current: Speaker };
  /** Draw a frame every frame (for frameloop="demand" canvases). */
  animate?: boolean;
  look?: Look;
  /** Called once the model is loaded and has drawn its first frame. */
  onReady?: () => void;
};

/** The character alone, as a node in a scene that owns camera and outline. */
export function RecruiterModel({ speaker, animate = true, look, onReady, ...group }: RecruiterModelProps) {
  const { scene: source, animations } = useGLTF(RECRUITER_MODEL);
  // useGLTF shares one cached scene; each character needs its own skeleton,
  // and a dressed one its own geometry and materials (the look is read once, as the rig reads it).
  const dress = look?.dress;
  const { scene, undress } = useMemo(() => {
    const clone = cloneSkinned(source);
    return { scene: clone, undress: dress?.(clone) ?? null };
  }, [source, dress]);
  // Freed GPU copies are re-made if the character is used again (a remount in development).
  useEffect(() => () => undress?.(), [undress]);
  const rig = useRef<RecruiterRig | null>(null);
  // Hidden until her shaders are compiled, so drawing her never waits on the driver.
  const prepared = useRef(false);
  const reported = useRef(false);
  const latest = useRef({ look, onReady });
  useEffect(() => {
    latest.current = { look, onReady };
  });
  // The next requested frame, at most MODEL_FPS a second (TalkingHead's modelFPS).
  const nextFrame = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (nextFrame.current) clearTimeout(nextFrame.current);
      // The building's scene outlives the character: let go of what its rig made.
      rig.current?.dispose();
      rig.current = null;
    },
    [],
  );

  // A frame as she mounts builds her rig and starts her preparation (below), alongside the
  // building's: nothing else may ask for one while its shaders compile, and the first frame waits for her.
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => invalidate(), [invalidate]);

  useFrame(({ gl, camera, invalidate, scene: root }, delta) => {
    if (!rig.current) {
      rig.current = new RecruiterRig(scene, animations, prefersReducedMotion(), latest.current.look, studioEnvironment(gl));
      // The rig gives her materials their final form: compile them while she stays hidden; the scene keeps drawing.
      showWhenPrepared(root, scene, () => {
        prepared.current = true;
        invalidate();
      });
    }
    rig.current.update(camera as THREE.PerspectiveCamera, null, delta, speaker.current);
    if (animate && nextFrame.current === null) {
      nextFrame.current = setTimeout(() => {
        nextFrame.current = null;
        invalidate();
      }, 1000 / MODEL_FPS);
    }
    // Ready once she is shown (her shaders compiled), so nothing waits on her unseen.
    if (!reported.current && prepared.current) {
      reported.current = true;
      latest.current.onReady?.();
    }
  });

  return (
    <group {...group}>
      <primitive object={scene} />
    </group>
  );
}

useGLTF.preload(RECRUITER_MODEL);
