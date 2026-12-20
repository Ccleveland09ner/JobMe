/**
 * Compiles the shadow pass's depth programs ahead of the first shadow render,
 * as renderer.compileAsync does for the colour pass (which never covers them).
 *
 * The shadow map draws each caster with one shared MeshDepthMaterial, varied
 * per caster by side, alpha and displacement (WebGLShadowMap.getDepthMaterial),
 * and the program also depends on the caster (skinned, instanced, morphed).
 * Programs are cached by those parameters, not by material instance, so a
 * stand-in depth material on a stand-in for each kind of caster compiles the
 * very programs the shadow pass will use.
 *
 * Only directional and spot shadows (MeshDepthMaterial) are covered: the
 * building has no point-light shadows.
 */

import * as THREE from "three";

const SHADOW_SIDE: Record<THREE.Side, THREE.Side> = {
  [THREE.FrontSide]: THREE.BackSide,
  [THREE.BackSide]: THREE.FrontSide,
  [THREE.DoubleSide]: THREE.DoubleSide,
};

type Caster = THREE.Mesh & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean; instanceColor?: unknown };

/**
 * Stand-in depth materials, one per variant, kept for the renderer's life: a
 * few tiny materials, and keeping them means their programs are never freed
 * before the shadow pass has taken its own reference.
 */
const standInMaterials = new WeakMap<THREE.WebGLRenderer, Map<string, THREE.MeshDepthMaterial>>();

/** The depth material getDepthMaterial would draw this caster's material with (PCF shadows). */
function depthMaterialFor(material: THREE.Material): THREE.MeshDepthMaterial {
  const source = material as THREE.Material & {
    map?: THREE.Texture | null;
    alphaMap?: THREE.Texture | null;
    displacementMap?: THREE.Texture | null;
    displacementScale?: number;
    displacementBias?: number;
  };
  const depth = new THREE.MeshDepthMaterial();
  depth.side = material.shadowSide ?? SHADOW_SIDE[material.side];
  depth.alphaMap = source.alphaMap ?? null;
  depth.alphaTest = material.alphaToCoverage ? 0.5 : material.alphaTest;
  depth.map = source.map ?? null;
  depth.displacementMap = source.displacementMap ?? null;
  depth.displacementScale = source.displacementScale ?? 1;
  depth.displacementBias = source.displacementBias ?? 0;
  depth.clipShadows = material.clipShadows;
  depth.clippingPlanes = material.clippingPlanes;
  depth.wireframe = (material as { wireframe?: boolean }).wireframe ?? false;
  return depth;
}

/** What makes two casters need different depth programs. */
function variant(caster: Caster, material: THREE.Material): string {
  const m = material as { map?: unknown; alphaMap?: unknown; displacementMap?: unknown; wireframe?: boolean };
  return [
    caster.isSkinnedMesh === true,
    caster.isInstancedMesh === true,
    caster.instanceColor != null,
    caster.morphTargetInfluences?.length ?? 0,
    material.shadowSide ?? SHADOW_SIDE[material.side],
    Boolean(m.map) && material.alphaTest > 0,
    Boolean(m.alphaMap) && material.alphaTest > 0,
    Boolean(m.displacementMap),
    material.alphaToCoverage,
    m.wireframe === true,
    material.clippingPlanes?.length ?? 0,
  ].join("|");
}

/**
 * Compiles the depth programs `root`'s shadow casters (hidden ones too) need
 * in `scene`, whose lights cast the shadows.
 */
export function compileShadowsAsync(
  gl: THREE.WebGLRenderer,
  root: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene,
): Promise<unknown> {
  if (!gl.shadowMap.enabled) return Promise.resolve();
  let casting = false;
  scene.traverseVisible((o) => {
    if ((o as THREE.Light).isLight && o.castShadow) casting = true;
  });
  if (!casting) return Promise.resolve();

  let materials = standInMaterials.get(gl);
  if (!materials) {
    materials = new Map();
    standInMaterials.set(gl, materials);
  }
  // One stand-in per kind of caster: the real caster underneath (its flags, geometry and skeleton), a depth material on top.
  const proxies = new Map<string, THREE.Object3D>();
  root.traverse((object) => {
    const caster = object as Caster;
    if (!caster.isMesh || !caster.castShadow) return;
    for (const material of Array.isArray(caster.material) ? caster.material : [caster.material]) {
      const key = variant(caster, material);
      if (proxies.has(key)) continue;
      let depth = materials.get(key);
      if (!depth) {
        depth = depthMaterialFor(material);
        materials.set(key, depth);
      }
      proxies.set(key, Object.create(caster, { material: { value: depth }, children: { value: [] } }) as THREE.Object3D);
    }
  });

  // The shadow pass draws into a render target (linear output, no tone mapping)
  // and without a scene, so without fog; the scene is still where the lights come from.
  const target = new THREE.WebGLRenderTarget(1, 1);
  const previous = gl.getRenderTarget();
  const fog = scene.fog;
  gl.setRenderTarget(target);
  scene.fog = null;
  try {
    // compileAsync builds every program synchronously and only waits asynchronously.
    return Promise.all([...proxies.values()].map((proxy) => gl.compileAsync(proxy, camera, scene)));
  } finally {
    scene.fog = fog;
    gl.setRenderTarget(previous);
    target.dispose();
  }
}
