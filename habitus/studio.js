// The bodies' look, shared with FORTIVS Gladiator (copied there verbatim): one
// neutral clay grey, lit like a photo studio. The room lights everything softly,
// one big key above front-left casts soft shadows (the bodies onto themselves
// too), a cool rim from behind draws the silhouette, and ambient occlusion
// darkens creases and contacts.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { makeRig } from './rig.js';

export const BODY = new THREE.Color('#bab6b0'); // no skin, no sex colours
/** The muscles an exercise works: its main ones red, those that help amber, and how strongly each covers the clay. */
export const WORK = { main: new THREE.Color('#e5484d'), help: new THREE.Color('#f5a524'), mainK: 0.85, helpK: 0.7 };

/** The studio on renderer, seen through cam. resize(w, h) takes CSS pixels; render() draws a frame. */
export function studio(renderer, cam) {
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap; // blurred, so the key reads as a big softbox, not a bare bulb
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.3; // fill well under the key (about 3 : 1), so the forms model
  const key = new THREE.DirectionalLight('#fff4e8', 3.6);
  key.position.set(-2.6, 4, 2.4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -2.5, right: 2.5, top: 3, bottom: -1, near: 0.5, far: 12 });
  key.shadow.radius = 10;
  key.shadow.blurSamples = 16;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.01;
  const rim = new THREE.DirectionalLight('#e8efff', 1.8);
  rim.position.set(2.4, 3, -3.6);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.28 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(key, rim, ground);
  // Multisampled, since the canvas's own antialiasing is lost once frames go through passes.
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, cam));
  const ao = new GTAOPass(scene, cam);
  ao.updateGtaoMaterial({ radius: 0.3, scale: 1.6, distanceFallOff: 0.5, samples: 16 }); // metres; armpits, crotch, chin, feet on the floor
  composer.addPass(ao);
  composer.addPass(new OutputPass());
  return {
    scene,
    resize(w, h) {
      composer.setSize(w, h);
      ao.setSize(w, h); // ponytail: occlusion at CSS pixels (a quarter of the work on a 2× screen); it is soft anyway
    },
    render: () => composer.render(),
    dispose() {
      composer.dispose();
      ao.dispose();
      scene.environment.dispose();
    },
  };
}

/** The clay the bodies are made of; vertex colours carry the fat map or the muscles. */
export const clay = () => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, specularIntensity: 0.6, sheen: 0.2, sheenRoughness: 0.7, sheenColor: new THREE.Color('#ffffff') });

/** A body to shape and pose: a skinned mesh of D's topology on its rig, in a pivot that turns it. Positions and colours are the caller's. */
export function makeBody(D, material) {
  const g = new THREE.BufferGeometry();
  g.setIndex(new THREE.BufferAttribute(D.tris, 1));
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(D.n * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(D.n * 3), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(D.skin.index, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(D.skin.weight, 4, true));
  const mesh = new THREE.SkinnedMesh(g, material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false; // a pose moves it past its rest bounds
  const pivot = new THREE.Group().add(mesh);
  return { g, mesh, pivot, rig: makeRig(mesh, D.n) };
}
