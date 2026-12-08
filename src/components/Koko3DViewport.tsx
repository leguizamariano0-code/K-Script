import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { State8D } from '../lib/kokoV2Canonical';

export interface Koko3DViewportProps {
  residuo3dUrl: string;
  state8D: State8D;
  autoRotate: boolean;
  resetSignal?: number;
  onModelInfo?: (info: { format: string; meshCount: number; vertices: number }) => void;
  onLoadError?: (message: string | null) => void;
  transparentBackground?: boolean;
}

interface TrackedMesh {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  restPositions: Float32Array;
}

const _tmpBox = new THREE.Box3();
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();
const _warmLightColor = new THREE.Color(0xfff2d6);
const _coldAlertColor = new THREE.Color(0xe94e5a);
const _hemiWarmSky = new THREE.Color(0xfaf5ff);
const _hemiColdSky = new THREE.Color(0x7dd3fc);
const _hemiGround = new THREE.Color(0x2a2433);

function decodeDataUrlBytes(url: string): { mime: string; bytes: Uint8Array } {
  const commaIdx = url.indexOf(',');
  let mime = 'model/gltf-binary';
  let b64 = url;
  if (url.startsWith('data:') && commaIdx >= 0) {
    const header = url.slice(5, commaIdx);
    const semiIdx = header.indexOf(';');
    mime = (semiIdx >= 0 ? header.slice(0, semiIdx) : header).trim().toLowerCase();
    b64 = url.slice(commaIdx + 1);
  }
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return { mime, bytes };
}

function buildFallbackKoriCrystal(): THREE.Group {
  const group = new THREE.Group();

  // 1. Primary silhouette: beveled crystal core
  const coreGeo = new THREE.IcosahedronGeometry(0.78, 1);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xaf9aca,
    metalness: 0.35,
    roughness: 0.28,
    emissive: 0x3b2654,
    emissiveIntensity: 0.25,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.castShadow = true;
  core.receiveShadow = true;
  group.add(core);

  // 2. Secondary silhouette: framing lattice cube
  const frameGeo = new THREE.BoxGeometry(1.35, 1.35, 1.35, 2, 2, 2);
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xe3e0d2,
    metalness: 0.65,
    roughness: 0.55,
    wireframe: true,
  });
  const frame = new THREE.Mesh(frameGeo, frameMat);
  group.add(frame);

  // 3. Accent detail: Solfeggio orbital ring
  const ringGeo = new THREE.TorusGeometry(1.12, 0.045, 16, 48);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xe94e5a,
    metalness: 0.85,
    roughness: 0.2,
    emissive: 0x5c141d,
    emissiveIntensity: 0.35,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 3;
  group.add(ring);

  return group;
}

function normalizeAndTrackModel(root: THREE.Object3D): TrackedMesh[] {
  _tmpBox.setFromObject(root);
  if (!_tmpBox.isEmpty()) {
    _tmpBox.getCenter(_tmpCenter);
    _tmpBox.getSize(_tmpSize);
    root.position.sub(_tmpCenter);
    const maxDim = Math.max(_tmpSize.x, _tmpSize.y, _tmpSize.z, 0.001);
    const normScale = 2.0 / maxDim;
    root.scale.multiplyScalar(normScale);
    root.position.multiplyScalar(normScale);
  }

  const tracked: TrackedMesh[] = [];
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      const origMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      let stdMat: THREE.MeshStandardMaterial;
      if (origMat && (origMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        stdMat = (origMat as THREE.MeshStandardMaterial).clone();
      } else {
        stdMat = new THREE.MeshStandardMaterial({
          color: 0xaf9aca,
          roughness: 0.38,
          metalness: 0.32,
        });
      }
      stdMat.side = THREE.DoubleSide;
      mesh.material = stdMat;

      const posAttr = mesh.geometry?.getAttribute('position');
      if (posAttr && posAttr.array instanceof Float32Array) {
        tracked.push({
          mesh,
          material: stdMat,
          restPositions: new Float32Array(posAttr.array),
        });
      }
    }
  });

  return tracked;
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.emissiveMap?.dispose();
        m.dispose();
      }
    }
  });
}

export function compute3D8DTelemetry(s: State8D) {
  const scale = 0.5 + (s.espacial / 0.95) * 1.5;
  const speed = 0.25 + s.conceptual * 1.15 + s.temporal * 1.85;
  const hueDeg = Math.round(
    Math.max(0, Math.min(1, (s.resonancia - 0.174) / (0.963 - 0.174))) * 360
  );
  const wireframe = s.incertidumbre >= 0.24;
  const jitter = s.incertidumbre > 0.12;
  const warmEthics = s.etica >= 0.91;
  return { scale, speed, hueDeg, wireframe, jitter, warmEthics };
}

export default function Koko3DViewport({
  residuo3dUrl,
  state8D,
  autoRotate,
  resetSignal = 0,
  onModelInfo,
  onLoadError,
  transparentBackground = false,
}: Koko3DViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<State8D>(state8D);
  const autoRotateRef = useRef<boolean>(autoRotate);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const pivotRef = useRef<THREE.Group | null>(null);
  const trackedRef = useRef<TrackedMesh[]>([]);
  const onModelInfoRef = useRef(onModelInfo);
  const onLoadErrorRef = useRef(onLoadError);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    stateRef.current = state8D;
  }, [state8D]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    onModelInfoRef.current = onModelInfo;
  }, [onModelInfo]);

  useEffect(() => {
    onLoadErrorRef.current = onLoadError;
  }, [onLoadError]);

  // Reset camera and model orientation when resetSignal increments
  useEffect(() => {
    if (resetSignal === 0) return;
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.set(2.9, 2.0, 3.4);
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
    if (pivotRef.current) {
      pivotRef.current.rotation.set(0, 0, 0);
    }
  }, [resetSignal]);

  // Initialize WebGLRenderer, Scene, RoomEnvironment, Lights, OrbitControls once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: transparentBackground,
      });
    } catch {
      setWebglUnavailable(true);
      onLoadErrorRef.current?.('WebGL no disponible en este entorno');
      return;
    }

    setWebglUnavailable(false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if (transparentBackground) {
      renderer.setClearColor(0x000000, 0);
    }

    const initW = Math.max(container.clientWidth || 800, 320);
    const initH = Math.max(container.clientHeight || 600, 240);
    renderer.setSize(initW, initH);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    if (transparentBackground) {
      scene.background = null;
    } else {
      scene.background = new THREE.Color(0x1d1d1b);
      scene.fog = new THREE.FogExp2(0x1d1d1b, 0.045);
    }

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(45, initW / initH, 0.1, 100);
    camera.position.set(2.9, 2.0, 3.4);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.4;
    controls.maxDistance = 12;
    controls.target.set(0, 0, 0);
    controlsRef.current = controls;

    // 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xfaf5ff, 0x2a2433, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff2d6, 1.8);
    keyLight.position.set(4, 6, 4);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xaf9aca, 1.1);
    rimLight.position.set(-4, 2.5, -4);
    scene.add(rimLight);

    // Grounded Kori coordinate disc + grid
    const grid = new THREE.GridHelper(10, 20, 0xaf9aca, 0x38343d);
    grid.position.y = -1.35;
    const gridMat = grid.material as THREE.Material;
    gridMat.transparent = true;
    gridMat.opacity = 0.35;
    gridMat.polygonOffset = true;
    gridMat.polygonOffsetFactor = -1;
    gridMat.polygonOffsetUnits = -1;
    scene.add(grid);

    const shadowDiscGeo = new THREE.CircleGeometry(2.4, 48);
    shadowDiscGeo.rotateX(-Math.PI / 2);
    const shadowDiscMat = new THREE.MeshStandardMaterial({
      color: 0x161614,
      roughness: 0.9,
      metalness: 0.1,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(shadowDiscGeo, shadowDiscMat);
    shadowDisc.position.y = -1.33;
    shadowDisc.receiveShadow = true;
    scene.add(shadowDisc);

    const modelPivot = new THREE.Group();
    scene.add(modelPivot);
    pivotRef.current = modelPivot;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(Math.floor(entry.contentRect.width), 200);
        const h = Math.max(Math.floor(entry.contentRect.height), 200);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    let currentScale = 1.0;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();
      const s = stateRef.current;

      // 1. Espacial -> Escala 0.5x a 2.0x
      const targetScale = 0.5 + (s.espacial / 0.95) * 1.5;
      currentScale = THREE.MathUtils.damp(currentScale, targetScale, 8, delta);
      modelPivot.scale.setScalar(currentScale);

      // 2. Conceptual + Temporal + Causal -> Rotación continua X, Y, Z
      const rotSpeed = 0.25 + s.conceptual * 1.15 + s.temporal * 1.85;
      if (autoRotateRef.current) {
        const causalBias = 0.15 + s.causal;
        modelPivot.rotation.y += delta * rotSpeed * (0.65 + causalBias * 1.1);
        modelPivot.rotation.x += delta * rotSpeed * (s.causal * 0.65);
        modelPivot.rotation.z += delta * rotSpeed * (Math.max(0, s.causal - 0.2) * 0.45);
      }

      // 3. Ética -> Temperatura e intensidad de luz (cálida vs alerta fría/rojiza)
      const eticaNorm = Math.max(0, Math.min(1, (s.etica - 0.85) / 0.14));
      keyLight.color.copy(_coldAlertColor).lerp(_warmLightColor, eticaNorm);
      hemiLight.color.copy(_hemiColdSky).lerp(_hemiWarmSky, eticaNorm);
      hemiLight.groundColor.copy(_hemiGround);

      // 4. Energética -> Intensidad luminosa y emisiva
      const energyNorm = Math.max(0.01, Math.min(1, s.energetica / 0.9));
      hemiLight.intensity = 0.35 + energyNorm * 1.25;
      keyLight.intensity = 0.85 + energyNorm * 2.1;

      // 5. Resonancia -> Color HSL del material y luz de contorno
      const hue = Math.max(0, Math.min(1, (s.resonancia - 0.174) / (0.963 - 0.174)));
      rimLight.color.setHSL(hue, 0.85, 0.6);

      // 6. Incertidumbre -> Wireframe (>= 0.24) + jitter cuántico de vértices (> 0.12)
      const useWireframe = s.incertidumbre >= 0.24;
      const jitterActive = s.incertidumbre > 0.12;
      const jitterAmp = jitterActive ? ((s.incertidumbre - 0.12) / 0.33) * 0.12 : 0;

      for (const entry of trackedRef.current) {
        entry.material.color.setHSL(hue, 0.72, 0.54);
        entry.material.emissive.setHSL(hue, 0.78, 0.28);
        entry.material.emissiveIntensity = 0.05 + energyNorm * 0.95;
        if (entry.material.wireframe !== useWireframe) {
          entry.material.wireframe = useWireframe;
        }

        const posAttr = entry.mesh.geometry.getAttribute('position');
        if (posAttr && posAttr.array instanceof Float32Array) {
          const arr = posAttr.array;
          const rest = entry.restPositions;
          if (jitterActive) {
            const len = Math.min(arr.length, rest.length);
            for (let i = 0; i < len; i += 3) {
              const phase = elapsed * 14 + i * 0.37;
              arr[i] = rest[i] + Math.sin(phase) * jitterAmp;
              arr[i + 1] = rest[i + 1] + Math.cos(phase * 1.3) * jitterAmp;
              arr[i + 2] = rest[i + 2] + Math.sin(phase * 0.7) * jitterAmp;
            }
            posAttr.needsUpdate = true;
          } else if (arr[0] !== rest[0] || arr[1] !== rest[1]) {
            arr.set(rest);
            posAttr.needsUpdate = true;
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (isSoftwareGl) {
      frameId = window.setTimeout(tick, 16);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      for (const child of [...modelPivot.children]) {
        modelPivot.remove(child);
        disposeObject3D(child);
      }
      trackedRef.current = [];
      grid.geometry.dispose();
      gridMat.dispose();
      shadowDiscGeo.dispose();
      shadowDiscMat.dispose();
      envTex.dispose();
      renderer.dispose();
      cameraRef.current = null;
      controlsRef.current = null;
      pivotRef.current = null;
    };
  }, []);

  // Load or reload 3D model when residuo3dUrl changes without recreating WebGLRenderer
  useEffect(() => {
    const pivot = pivotRef.current;
    if (!pivot || !residuo3dUrl) return;

    let cancelled = false;

    const clearPrevious = () => {
      for (const child of [...pivot.children]) {
        pivot.remove(child);
        disposeObject3D(child);
      }
      trackedRef.current = [];
    };

    const mountRoot = (root: THREE.Object3D, formatLabel: string) => {
      if (cancelled) {
        disposeObject3D(root);
        return;
      }
      clearPrevious();
      const tracked = normalizeAndTrackModel(root);
      pivot.add(root);
      trackedRef.current = tracked;
      const totalVertices = tracked.reduce(
        (acc, t) => acc + Math.floor(t.restPositions.length / 3),
        0
      );
      onLoadErrorRef.current?.(null);
      onModelInfoRef.current?.({
        format: formatLabel,
        meshCount: tracked.length,
        vertices: totalVertices,
      });
    };

    try {
      const { mime, bytes } = decodeDataUrlBytes(residuo3dUrl);
      const isGlb =
        bytes.length >= 4 &&
        bytes[0] === 0x67 &&
        bytes[1] === 0x6c &&
        bytes[2] === 0x54 &&
        bytes[3] === 0x46;
      const isLegacyObjStub =
        bytes.length >= 4 &&
        bytes[0] === 0x4f &&
        bytes[1] === 0x62 &&
        bytes[2] === 0x6a &&
        bytes[3] === 0x00;

      if (isGlb) {
        const loader = new GLTFLoader();
        const arrayBuf = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(arrayBuf).set(bytes);
        loader.parse(
          arrayBuf,
          '',
          (gltf) => {
            mountRoot(gltf.scene, 'GLB');
          },
          (err) => {
            console.warn('[Koko3DViewport] Error parseando GLB, usando cristal procedural:', err);
            mountRoot(buildFallbackKoriCrystal(), 'GLB (Cristal Fallback)');
          }
        );
      } else if (isLegacyObjStub) {
        mountRoot(buildFallbackKoriCrystal(), 'OBJ (Cristal Kori)');
      } else {
        const text = new TextDecoder('utf-8').decode(bytes);
        if (text.trimStart().startsWith('{') || mime.includes('gltf+json')) {
          const loader = new GLTFLoader();
          loader.parse(
            text,
            '',
            (gltf) => {
              mountRoot(gltf.scene, 'glTF');
            },
            (err) => {
              console.warn('[Koko3DViewport] Error parseando glTF JSON:', err);
              mountRoot(buildFallbackKoriCrystal(), 'glTF (Cristal Fallback)');
            }
          );
        } else {
          const objLoader = new OBJLoader();
          const objGroup = objLoader.parse(text);
          if (objGroup.children.length > 0) {
            mountRoot(objGroup, 'OBJ');
          } else {
            mountRoot(buildFallbackKoriCrystal(), 'OBJ (Cristal Fallback)');
          }
        }
      }
    } catch (err) {
      console.error('[Koko3DViewport] Error decodificando residuo_3d:', err);
      onLoadErrorRef.current?.('No se pudo decodificar el modelo 3D Base64');
      mountRoot(buildFallbackKoriCrystal(), '3D Fallback');
    }

    return () => {
      cancelled = true;
    };
  }, [residuo3dUrl]);

  if (webglUnavailable) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#1D1D1B] text-[#E3E0D2] p-6 text-center">
        <p className="text-sm font-bold text-[#e94e5a]">WebGL no disponible</p>
        <p className="text-xs text-white/70 mt-1">
          El modelo 3D fue verificado por Magic Bytes, pero el navegador no soporta contexto WebGL.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      data-testid="koko-3d-canvas-container"
      className="w-full h-full relative"
    />
  );
}
