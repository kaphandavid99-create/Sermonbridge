"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import {
  PROJECTOR_THEMES,
  type ProjectorThemeId,
} from "@/lib/projector-themes";

type ProjectorThreeBackdropProps = {
  themeId: ProjectorThemeId;
  accent: string;
};

const particleVertexShader = `
precision highp float;

attribute float aSize;
attribute float aSeed;
uniform float uTime;
uniform float uTheme;
uniform float uPixelRatio;
varying float vSeed;
varying float vAlpha;
varying float vRotation;

void main() {
  vec3 point = position;
  float seed = aSeed;
  float phase = seed * 31.0;
  float speed = 0.10 + seed * 0.22;

  if (uTheme < 0.5) {
    point.y = mod(point.y + uTime * speed, 8.0) - 4.0;
    point.x += sin(uTime * 0.36 + phase) * 0.22;
  } else if (uTheme < 1.5) {
    point.y = mod(point.y - uTime * speed * 0.55, 8.0) - 4.0;
    point.x += sin(point.y * 1.7 + uTime * 0.25) * 0.14;
  } else if (uTheme < 2.5) {
    point.x = floor(point.x * 2.0 + 0.5) * 0.5;
    point.y += sin(uTime * 0.8 + point.z) * 0.12;
  } else if (uTheme < 3.5) {
    float angle = point.z * 0.7 + uTime * 0.26;
    point.x += sin(angle + phase) * 0.52;
    point.y += cos(angle * 0.8 + phase) * 0.22;
  } else if (uTheme < 4.5) {
    point.x += sin(point.z * 0.8 + uTime * 0.32 + phase) * 0.72;
    point.y += sin(point.z * 0.35 + uTime * 0.17) * 0.16;
  } else if (uTheme < 5.5) {
    point.y = mod(point.y + uTime * speed * 1.2, 8.0) - 4.0;
    point.x += sin(uTime * 0.45 + phase) * 0.34;
  } else if (uTheme < 6.5) {
    float radius = length(point.xy);
    point.xy *= 1.0 + sin(uTime * 0.38 + radius * 2.0) * 0.035;
  } else if (uTheme < 7.5) {
    point.z = mod(point.z + uTime * speed * 1.8 + 8.0, 16.0) - 8.0;
  } else if (uTheme < 8.5) {
    point.y = mod(point.y + uTime * speed * 1.65, 8.0) - 4.0;
    point.x += sin(uTime * 1.1 + phase) * 0.25;
  } else if (uTheme < 9.5) {
    float angle = uTime * 0.18 + seed * 5.0;
    point.xz = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * point.xz;
  } else if (uTheme < 10.5) {
    point.y += sin(point.x * 0.62 + uTime * 0.28) * 0.42;
    point.x += cos(point.z * 0.3 + uTime * 0.15) * 0.18;
  } else if (uTheme < 11.5) {
    point.x += sin(uTime * 0.48 + point.y * 2.2 + phase) * 0.26;
    point.y += cos(uTime * 0.31 + point.x * 1.4) * 0.11;
  } else if (uTheme < 12.5) {
    float angle = phase + uTime * 0.22;
    point.x = cos(angle) * (2.0 + seed * 2.4);
    point.y = sin(angle) * 0.42 + 1.2;
  } else if (uTheme < 13.5) {
    point.x += sin(point.z * 0.52 + uTime * 0.55) * 0.58;
    point.y += sin(point.z * 0.21 + uTime * 0.24) * 0.13;
  } else {
    point.x = floor(point.x * 1.5 + 0.5) * 0.66;
    point.y += sin(uTime * 0.28 + point.x) * 0.12;
  }

  vec4 viewPosition = modelViewMatrix * vec4(point, 1.0);
  float depth = clamp(1.0 + viewPosition.z * -0.12, 0.45, 2.1);
  float textSafe = smoothstep(0.35, 1.15, length(vec2(point.x * 0.42, point.y * 0.72)));
  vAlpha = (0.16 + seed * 0.38) * smoothstep(12.0, 2.0, -viewPosition.z) * textSafe;
  vSeed = seed;
  vRotation = phase + uTime * (0.08 + seed * 0.16);
  gl_Position = projectionMatrix * viewPosition;
  gl_PointSize = aSize * uPixelRatio * depth;
}
`;

const particleFragmentShader = `
precision highp float;

uniform float uTheme;
uniform vec3 uAccent;
varying float vSeed;
varying float vAlpha;
varying float vRotation;

void main() {
  vec2 point = (gl_PointCoord - 0.5) * 2.0;
  float cosine = cos(vRotation);
  float sine = sin(vRotation);
  point = mat2(cosine, -sine, sine, cosine) * point;
  float radius = length(point);
  float alpha = 0.0;
  vec3 color = uAccent;

  if (uTheme < 0.5) {
    alpha = max(1.0 - smoothstep(0.03, 0.10, abs(point.x)), 1.0 - smoothstep(0.03, 0.10, abs(point.y)));
    alpha *= 1.0 - smoothstep(0.48, 1.0, radius);
    color = mix(vec3(1.0, 0.46, 0.08), vec3(1.0, 0.94, 0.67), step(0.55, vSeed));
  } else if (uTheme < 1.5) {
    alpha = 1.0 - smoothstep(0.12, 0.55, radius);
    color = mix(vec3(0.72, 0.48, 0.22), vec3(1.0, 0.88, 0.68), step(0.5, vSeed));
  } else if (uTheme < 2.5) {
    alpha = 1.0 - smoothstep(0.52, 0.58, abs(point.x) + abs(point.y));
    color = mix(vec3(0.12, 0.62, 0.82), vec3(0.72, 1.0, 0.92), step(0.45, vSeed));
  } else if (uTheme < 3.5) {
    alpha = 1.0 - smoothstep(0.48, 0.56, abs(point.x) + abs(point.y));
    color = mix(vec3(0.76, 0.22, 0.42), vec3(1.0, 0.74, 0.58), step(0.5, vSeed));
  } else if (uTheme < 4.5) {
    float ribbon = 1.0 - smoothstep(0.03, 0.13, abs(point.y - sin(point.x * 3.0) * 0.25));
    alpha = ribbon * (1.0 - smoothstep(0.45, 1.0, radius));
    color = mix(vec3(0.12, 0.75, 0.56), vec3(0.72, 1.0, 0.84), step(0.5, vSeed));
  } else if (uTheme < 5.5) {
    float rim = smoothstep(0.40, 0.48, radius) * (1.0 - smoothstep(0.55, 0.62, radius));
    alpha = max(rim, 1.0 - smoothstep(0.02, 0.09, radius));
    color = mix(vec3(0.12, 0.54, 0.76), vec3(0.74, 0.96, 1.0), step(0.5, vSeed));
  } else if (uTheme < 6.5) {
    alpha = 1.0 - smoothstep(0.48, 0.56, abs(point.x) + abs(point.y));
    color = mix(vec3(1.0, 0.25, 0.07), vec3(1.0, 0.92, 0.58), step(0.58, vSeed));
  } else if (uTheme < 7.5) {
    float core = 1.0 - smoothstep(0.03, 0.12, radius);
    float rays = max(1.0 - smoothstep(0.02, 0.08, abs(point.x)), 1.0 - smoothstep(0.02, 0.08, abs(point.y)));
    alpha = max(core, rays * (1.0 - smoothstep(0.35, 0.9, radius)));
    color = mix(vec3(0.48, 0.58, 1.0), vec3(0.88, 0.82, 1.0), step(0.5, vSeed));
  } else if (uTheme < 8.5) {
    alpha = 1.0 - smoothstep(0.22, 0.52, abs(point.x) + abs(point.y));
    color = mix(vec3(1.0, 0.16, 0.025), vec3(1.0, 0.72, 0.16), step(0.45, vSeed));
  } else if (uTheme < 9.5) {
    float prism = 1.0 - smoothstep(0.50, 0.58, abs(point.x) + abs(point.y));
    alpha = prism;
    color = mix(vec3(0.35, 0.85, 1.0), vec3(1.0, 0.42, 0.72), step(0.5, vSeed));
  } else if (uTheme < 10.5) {
    alpha = 1.0 - smoothstep(0.24, 0.58, abs(point.x) + abs(point.y * 0.65));
    color = mix(vec3(0.68, 0.34, 0.12), vec3(1.0, 0.72, 0.34), step(0.5, vSeed));
  } else if (uTheme < 11.5) {
    float leaf = 1.0 - smoothstep(0.22, 0.50, abs(point.x) + abs(point.y * 1.7));
    alpha = leaf;
    color = mix(vec3(0.17, 0.52, 0.24), vec3(0.72, 0.96, 0.58), step(0.5, vSeed));
  } else if (uTheme < 12.5) {
    float crown = 1.0 - smoothstep(0.28, 0.42, abs(point.x) + abs(point.y * 0.55));
    alpha = crown;
    color = mix(vec3(1.0, 0.50, 0.06), vec3(1.0, 0.96, 0.64), step(0.5, vSeed));
  } else if (uTheme < 13.5) {
    float stream = 1.0 - smoothstep(0.04, 0.16, abs(point.y - sin(point.x * 2.5) * 0.22));
    alpha = stream * (1.0 - smoothstep(0.48, 1.0, radius));
    color = mix(vec3(0.08, 0.64, 0.90), vec3(0.62, 1.0, 0.88), step(0.5, vSeed));
  } else {
    float pillar = max(1.0 - smoothstep(0.03, 0.10, abs(point.x)), 1.0 - smoothstep(0.03, 0.10, abs(point.y)));
    alpha = pillar * (1.0 - smoothstep(0.45, 1.0, radius));
    color = mix(vec3(0.58, 0.38, 0.18), vec3(1.0, 0.89, 0.62), step(0.5, vSeed));
  }

  gl_FragColor = vec4(color, alpha * vAlpha);
}
`;

function createParticleGeometry(count: number) {
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const seeds = new Float32Array(count);
  let seed = 0x9e3779b9;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };

  for (let index = 0; index < count; index += 1) {
    positions[index * 3] = (random() * 2 - 1) * 5.4;
    positions[index * 3 + 1] = (random() * 2 - 1) * 4.2;
    positions[index * 3 + 2] = random() * -14 + 2;
    sizes[index] = 3.2 + random() * 8.2;
    seeds[index] = random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  return geometry;
}

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    materials.forEach((material) => material?.dispose());
  });
}

function createThemeSetPiece(themeId: string) {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    color: 0x8b6a42,
    roughness: 0.62,
    metalness: 0.18,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
    wireframe: themeId === "constellation",
  });

  const createMesh = (geometry: THREE.BufferGeometry, position: THREE.Vector3, scale = 1) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    mesh.scale.setScalar(scale);
    mesh.rotation.set(
      themeId === "modern" ? Math.PI / 4 : 0,
      themeId === "evening" ? Math.PI / 5 : 0,
      themeId === "stainedglass" ? Math.PI / 6 : 0,
    );
    group.add(mesh);
  };

  if (themeId === "cathedral") {
    createMesh(new THREE.TorusGeometry(1.6, 0.12, 12, 48, Math.PI), new THREE.Vector3(-2.2, 0.2, -3), 1);
    createMesh(new THREE.TorusGeometry(1.6, 0.12, 12, 48, Math.PI), new THREE.Vector3(2.2, 0.2, -3), 1);
  } else if (themeId === "linen") {
    createMesh(new THREE.PlaneGeometry(3.8, 2.2, 12, 8), new THREE.Vector3(0, 0.1, -3), 1);
    createMesh(new THREE.PlaneGeometry(2.4, 1.2, 12, 8), new THREE.Vector3(1.8, 0.8, -2.2), 0.8);
  } else if (themeId === "modern") {
    createMesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.Vector3(-1.6, 0, -3), 1);
    createMesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.Vector3(1.7, 0.8, -2.6), 1);
  } else if (themeId === "evening") {
    createMesh(new THREE.TorusGeometry(1.8, 0.16, 12, 64), new THREE.Vector3(0, 0.2, -3), 1);
    createMesh(new THREE.TorusGeometry(1.05, 0.11, 12, 48), new THREE.Vector3(0, 0.2, -2.4), 1);
  } else if (themeId === "aurora") {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4, -1.2, -4),
      new THREE.Vector3(-1.5, 1.5, -3),
      new THREE.Vector3(1.4, 0.2, -3),
      new THREE.Vector3(4, 2, -4),
    ]);
    createMesh(new THREE.TubeGeometry(curve, 64, 0.12, 8, false), new THREE.Vector3(), 1);
  } else if (themeId === "ocean") {
    createMesh(new THREE.SphereGeometry(1.2, 32, 24), new THREE.Vector3(-1.8, 0, -3), 1);
    createMesh(new THREE.SphereGeometry(0.8, 24, 18), new THREE.Vector3(1.8, 0.7, -2.8), 1);
  } else if (themeId === "sunrise") {
    createMesh(new THREE.TorusGeometry(2.1, 0.2, 16, 64), new THREE.Vector3(0, 0.5, -4), 1);
    createMesh(new THREE.SphereGeometry(1.2, 32, 24), new THREE.Vector3(0, 0.5, -3.5), 1);
  } else if (themeId === "constellation") {
    createMesh(new THREE.IcosahedronGeometry(2.1, 2), new THREE.Vector3(0, 0.2, -3), 1);
  } else if (themeId === "flame") {
    createMesh(new THREE.ConeGeometry(1.3, 3.8, 32), new THREE.Vector3(-1.4, -0.2, -3), 1);
    createMesh(new THREE.ConeGeometry(0.9, 3.0, 28), new THREE.Vector3(1.4, -0.45, -2.8), 1);
  } else if (themeId === "stainedglass") {
    createMesh(new THREE.OctahedronGeometry(1.8, 1), new THREE.Vector3(-1.4, 0.2, -3), 1);
    createMesh(new THREE.OctahedronGeometry(1.2, 1), new THREE.Vector3(1.8, 0.8, -2.7), 1);
  } else if (themeId === "desert") {
    createMesh(new THREE.PlaneGeometry(6, 2.8, 24, 12), new THREE.Vector3(0, -0.5, -3), 1);
  } else if (themeId === "garden") {
    createMesh(new THREE.ConeGeometry(1.4, 3.2, 24), new THREE.Vector3(-1.7, -0.2, -3), 1);
    createMesh(new THREE.ConeGeometry(1.1, 2.6, 24), new THREE.Vector3(1.8, -0.25, -2.8), 1);
  } else if (themeId === "celestial-crown") {
    createMesh(new THREE.TorusKnotGeometry(1.45, 0.25, 96, 12), new THREE.Vector3(0, 0.3, -3), 1);
  } else if (themeId === "living-river") {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4, -0.8, -3),
      new THREE.Vector3(-1.5, 0.6, -2.8),
      new THREE.Vector3(1.2, -0.4, -3),
      new THREE.Vector3(4, 1.2, -3.5),
    ]);
    createMesh(new THREE.TubeGeometry(curve, 72, 0.16, 10, false), new THREE.Vector3(), 1);
  } else if (themeId === "sanctuary") {
    createMesh(new THREE.CylinderGeometry(0.45, 0.62, 4.5, 24), new THREE.Vector3(-2.2, 0, -3), 1);
    createMesh(new THREE.CylinderGeometry(0.45, 0.62, 4.5, 24), new THREE.Vector3(2.2, 0, -3), 1);
  } else {
    createMesh(new THREE.IcosahedronGeometry(1.6, 1), new THREE.Vector3(), 1);
  }

  group.userData.material = material;
  return group;
}

function createThemeSetPieces() {
  const groups = new Map<string, THREE.Group>();
  for (const theme of PROJECTOR_THEMES) {
    const group = createThemeSetPiece(theme.id);
    group.visible = false;
    groups.set(theme.id, group);
  }
  return groups;
}

export function ProjectorThreeBackdrop({ themeId, accent }: ProjectorThreeBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const themeIdRef = useRef(themeId);
  const accentRef = useRef(accent);

  useEffect(() => {
    themeIdRef.current = themeId;
    accentRef.current = accent;
  }, [themeId, accent]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: false,
        antialias: false,
        powerPreference: "high-performance",
      });
    } catch (error) {
      console.error("Could not initialize the Three.js projector background.", error);
      return;
    }

    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x050402, 0.055);
    scene.background = new THREE.Color(PROJECTOR_THEMES[0].background);

    const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.1, 80);
    camera.position.set(0, 0.15, 6.8);

    const particleGeometry = createParticleGeometry(420);
    const particleUniforms = {
      uTime: { value: 0 },
      uTheme: { value: PROJECTOR_THEMES.findIndex((theme) => theme.id === themeIdRef.current) },
      uPixelRatio: { value: 1 },
      uAccent: { value: new THREE.Color(accentRef.current) },
    };
    const particleMaterial = new THREE.ShaderMaterial({
      uniforms: particleUniforms,
      vertexShader: particleVertexShader,
      fragmentShader: particleFragmentShader,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const particles = new THREE.Points(particleGeometry, particleMaterial);
    scene.add(particles);

    const setPieces = createThemeSetPieces();
    scene.add(...setPieces.values());

    const ambient = new THREE.AmbientLight(0xffb25b, 0.12);
    scene.add(ambient);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1920, 1080), 0.28, 0.34, 0.78);
    composer.addPass(bloom);

    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.35);
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      composer.setPixelRatio(pixelRatio);
      composer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      particleUniforms.uPixelRatio.value = pixelRatio;
      bloom.resolution.set(width * pixelRatio, height * pixelRatio);
    };

    let frameId: number | null = null;
    let lastFrameTime = 0;
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");

    const renderFrame = (time: number) => {
      const selectedTheme = PROJECTOR_THEMES.find((theme) => theme.id === themeIdRef.current) ?? PROJECTOR_THEMES[0];
      particleUniforms.uTime.value = motionPreference.matches ? 0 : time * 0.001;
      particleUniforms.uTheme.value = PROJECTOR_THEMES.indexOf(selectedTheme);
      particleUniforms.uAccent.value.set(accentRef.current);
      scene.background = new THREE.Color(selectedTheme.background);
      scene.fog?.color.set(selectedTheme.background);
      const seconds = time * 0.001;
      setPieces.forEach((piece, id) => {
        piece.visible = id === selectedTheme.id;
        if (piece.visible) {
          piece.rotation.y = seconds * 0.12;
          piece.position.y = Math.sin(seconds * 0.36) * 0.12;
        }
        const material = piece.userData.material as THREE.MeshStandardMaterial;
        material.color.set(selectedTheme.accent);
        material.emissive.set(selectedTheme.accent);
        material.emissiveIntensity = 0.16;
      });

      camera.position.x = Math.sin(seconds * 0.12) * 0.12;
      camera.position.y = 0.15 + Math.cos(seconds * 0.09) * 0.05;
      camera.position.z = 6.8;
      camera.lookAt(0, 0, -4);
      composer.render();
    };

    const animate = (time: number) => {
      if (document.hidden) {
        frameId = null;
        return;
      }
      if (time - lastFrameTime >= 1000 / 30) {
        renderFrame(time);
        lastFrameTime = time;
      }
      frameId = window.requestAnimationFrame(animate);
    };

    const stopAnimation = () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      frameId = null;
    };
    const startAnimation = () => {
      if (!document.hidden && frameId === null) frameId = window.requestAnimationFrame(animate);
    };
    const handleVisibility = () => {
      if (document.hidden) stopAnimation();
      else startAnimation();
    };

    resize();
    renderFrame(0);
    startAnimation();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      stopAnimation();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", handleVisibility);
      particleGeometry.dispose();
      particleMaterial.dispose();
      setPieces.forEach(disposeObject);
      composer.dispose();
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 h-full w-full" />;
}
