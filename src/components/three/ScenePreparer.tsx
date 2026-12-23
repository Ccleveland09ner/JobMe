"use client";

/**
 * Draws the canvas once its shaders are compiled (see prepare.ts). Priority 1
 * takes over rendering from R3F, after every other frame callback, so an
 * object built earlier in the same frame is queued before the draw.
 *
 * Mount it inside the building's content (under WithStudioEnvironment), so the
 * first round compiles the building itself.
 */

import { useFrame, useThree } from "@react-three/fiber";
import type * as THREE from "three";
import { type ReactNode, use, useLayoutEffect, useState } from "react";

import { prepareStudioEnvironment } from "./environment";
import { pixelsPainted } from "./pixelJobs";
import { registerPreparation, requestPreparation, ScenePreparation } from "./prepare";
import { compileShadowsAsync } from "./shadows";

/**
 * The colour pass and the shadow pass's depth programs, together; and the
 * textures still being painted off the main thread (pixelJobs.ts), so nothing
 * is shown, or uploaded, before its pixels are in.
 */
const compileAll = (gl: THREE.WebGLRenderer, root: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene) =>
  Promise.all([gl.compileAsync(root, camera, scene), compileShadowsAsync(gl, root, camera, scene), pixelsPainted()]);

export function ScenePreparer({ onFirstDraw }: { onFirstDraw?: () => void }) {
  const scene = useThree((s) => s.scene);
  const [preparation] = useState(() => new ScenePreparation(compileAll));
  useLayoutEffect(() => registerPreparation(scene, preparation), [scene, preparation]);

  useFrame(({ gl, scene, camera, invalidate }) => {
    if (preparation.frame(gl, scene, camera, invalidate)) onFirstDraw?.();
  }, 1);

  return null;
}

/**
 * Mounts its children once the studio environment is built without stalling
 * (environment.ts), then asks for their shaders to be prepared. Place it under
 * a <Suspense>. Materials that read studioEnvironment() then find it cached.
 */
export function WithStudioEnvironment({ children }: { children: ReactNode }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  use(prepareStudioEnvironment(gl));
  // After the children have mounted (a parent's layout effect runs after its children's).
  useLayoutEffect(() => requestPreparation(scene), [scene]);
  return children;
}
