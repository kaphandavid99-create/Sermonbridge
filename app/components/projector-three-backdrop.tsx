"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import {
  PROJECTOR_THEMES,
  type ProjectorThemeId,
} from "@/lib/projector-themes";

type ProjectorThreeBackdropProps = {
  themeId: ProjectorThemeId;
  accent: string;
};

const backgroundVertexShader = `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const backgroundFragmentShader = `
precision mediump float;

uniform vec3 uBackground;

void main() {
  gl_FragColor = vec4(uBackground, 1.0);
  #include <colorspace_fragment>
}
`;

const particleVertexShader = `
precision mediump float;

attribute float aSize;
attribute float aSeed;
uniform float uTime;
uniform float uTheme;
uniform float uAspect;
uniform float uPixelRatio;
varying float vSeed;
varying float vAlpha;
varying float vRotation;

void main() {
  vec3 point = position;
  float drift = 0.08 + aSeed * 0.2;
  float rotationSpeed = 0.12 + aSeed * 0.3;
  if (uTheme > 3.5 && uTheme < 4.5) {
    point.y = mod(point.y + 1.0 - uTime * drift, 2.0) - 1.0;
  } else if (uTheme > 4.5 && uTheme < 5.5) {
    point.y = mod(point.y + 1.0 + uTime * drift, 2.0) - 1.0;
  } else if ((uTheme > 2.5 && uTheme < 3.5) || (uTheme > 5.5 && uTheme < 7.5) || uTheme > 10.5) {
    point.y = mod(point.y + 1.0 - uTime * drift * 0.42, 2.0) - 1.0;
    rotationSpeed *= 1.8;
  } else if (uTheme > 7.5 && uTheme < 8.5) {
    point.y = mod(point.y + 1.0 + uTime * drift * 1.25, 2.0) - 1.0;
  } else {
    point.y = mod(point.y + 1.0 + uTime * drift * 0.3, 2.0) - 1.0;
  }

  point.x += sin(uTime * 0.22 + aSeed * 18.0 + position.y * 3.0) * 0.055;
  point.x *= min(uAspect / 1.65, 1.0);
  float sideLight = smoothstep(0.04, 0.72, abs(position.x));
  float textSafeArea = smoothstep(0.2, 0.85, length(vec2(point.x, point.y * 1.4)));
  float twinkle = 0.68 + 0.32 * sin(uTime * (0.8 + aSeed * 1.8) + aSeed * 24.0);
  vAlpha = mix(0.18, 0.76, sideLight) * mix(0.1, 1.0, textSafeArea) * twinkle;
  if (uTheme > 3.5 && uTheme < 4.5) vAlpha *= 0.9;
  if (uTheme > 7.5 && uTheme < 8.5) vAlpha *= 0.72;
  vSeed = aSeed;
  vRotation = aSeed * 6.2831853 + uTime * rotationSpeed;
  gl_Position = vec4(point, 1.0);

  float sizeBoost = 1.0;
  if (uTheme > 4.5 && uTheme < 5.5) sizeBoost = 1.45;
  if ((uTheme > 2.5 && uTheme < 3.5) || (uTheme > 5.5 && uTheme < 7.5) || uTheme > 10.5) sizeBoost = 1.2;
  gl_PointSize = aSize * (0.75 + position.z * 0.8) * sizeBoost * uPixelRatio;
}
`;

const particleFragmentShader = `
precision mediump float;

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

  if (uTheme > 3.5 && uTheme < 4.5) {
    float snowflake = 0.0;
    for (int arm = 0; arm < 3; arm++) {
      float angle = float(arm) * 1.04719755;
      vec2 flake = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * point;
      float shaft = (1.0 - smoothstep(0.035, 0.09, abs(flake.x))) * (1.0 - smoothstep(0.72, 0.98, abs(flake.y)));
      float branch = (1.0 - smoothstep(0.035, 0.085, abs(abs(flake.x) - (0.36 - abs(flake.y) * 0.35)))) *
        (1.0 - smoothstep(0.025, 0.075, abs(abs(flake.y) - 0.4))) *
        step(0.28, abs(flake.y));
      snowflake = max(snowflake, max(shaft, branch));
    }
    alpha = snowflake;
    color = mix(vec3(0.48, 0.82, 1.0), vec3(0.9, 0.98, 1.0), step(0.5, vSeed));
  } else if (uTheme > 4.5 && uTheme < 5.5) {
    float rim = smoothstep(0.47, 0.52, radius) * (1.0 - smoothstep(0.65, 0.7, radius));
    float highlight = 1.0 - smoothstep(0.04, 0.08, length(point - vec2(-0.3, 0.32)));
    alpha = max(rim, highlight);
    color = mix(vec3(0.26, 0.86, 1.0), vec3(0.82, 0.98, 1.0), step(0.5, vSeed));
  } else if ((uTheme > 2.5 && uTheme < 3.5) || (uTheme > 5.5 && uTheme < 6.5) || uTheme > 10.5) {
    float petals = 0.0;
    for (int petalIndex = 0; petalIndex < 5; petalIndex++) {
      float angle = float(petalIndex) * 1.25663706;
      vec2 petalCenter = vec2(cos(angle), sin(angle)) * 0.24;
      float petal = 1.0 - smoothstep(0.16, 0.29, length(point - petalCenter));
      petals = max(petals, petal);
    }
    float flowerCenter = 1.0 - step(0.15, radius);
    alpha = max(petals, flowerCenter);
    vec3 petalColor = mix(vec3(1.0, 0.32, 0.68), vec3(1.0, 0.74, 0.34), step(0.5, vSeed));
    if (uTheme > 10.5) petalColor = mix(vec3(1.0, 0.32, 0.72), vec3(0.8, 0.58, 1.0), step(0.5, vSeed));
    color = flowerCenter > 0.5 ? vec3(1.0, 0.88, 0.42) : petalColor;
  } else if (uTheme > 7.5 && uTheme < 8.5) {
    float ember = 1.0 - smoothstep(0.35, 0.5, abs(point.x) + abs(point.y * 0.55));
    alpha = ember;
    color = mix(vec3(1.0, 0.22, 0.035), vec3(1.0, 0.78, 0.24), step(0.5, vSeed));
  } else if (uTheme > 8.5 && uTheme < 9.5) {
    float diamond = 1.0 - smoothstep(0.52, 0.58, abs(point.x) + abs(point.y));
    alpha = diamond;
    color = mix(vec3(0.4, 0.95, 1.0), vec3(1.0, 0.42, 0.76), step(0.5, vSeed));
  } else {
    float rays = max(1.0 - smoothstep(0.035, 0.12, abs(point.x)), 1.0 - smoothstep(0.035, 0.12, abs(point.y)));
    alpha = rays * (1.0 - smoothstep(0.45, 0.98, radius));
    if (uTheme > 1.5 && uTheme < 2.5) {
      float diamond = 1.0 - smoothstep(0.55, 0.62, abs(point.x) + abs(point.y));
      alpha = max(diamond, alpha * 0.25);
      color = mix(vec3(0.4, 0.92, 0.96), vec3(0.86, 0.96, 1.0), step(0.5, vSeed));
    } else {
      color = mix(uAccent, vec3(1.0, 0.9, 0.68), step(0.7, vSeed));
    }
  }

  gl_FragColor = vec4(color, alpha * vAlpha);
  #include <colorspace_fragment>
}
`;

function createParticleGeometry() {
  const count = 112;
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const seeds = new Float32Array(count);
  let seed = 2463534242;
  const random = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };

  for (let index = 0; index < count; index++) {
    positions[index * 3] = (random() * 2 - 1) * 1.4;
    positions[index * 3 + 1] = (random() * 2 - 1);
    positions[index * 3 + 2] = random();
    sizes[index] = 7 + random() * 7;
    seeds[index] = random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  return geometry;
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
        powerPreference: "low-power",
      });
    } catch (error) {
      console.error("Could not initialize the Three.js projector background.", error);
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.Camera();
    const getThemeIndex = () => PROJECTOR_THEMES.findIndex((theme) => theme.id === themeIdRef.current);
    const backgroundUniforms = {
      uBackground: { value: new THREE.Color(PROJECTOR_THEMES[0].background) },
    };
    const backgroundGeometry = new THREE.PlaneGeometry(2, 2);
    const backgroundMaterial = new THREE.ShaderMaterial({
      uniforms: backgroundUniforms,
      vertexShader: backgroundVertexShader,
      fragmentShader: backgroundFragmentShader,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });
    scene.add(new THREE.Mesh(backgroundGeometry, backgroundMaterial));

    const particleGeometry = createParticleGeometry();
    const particleUniforms = {
      uTime: { value: 0 },
      uTheme: { value: getThemeIndex() },
      uAspect: { value: 1 },
      uPixelRatio: { value: 1 },
      uAccent: { value: new THREE.Color(accentRef.current) },
    };
    const particleMaterial = new THREE.ShaderMaterial({
      uniforms: particleUniforms,
      vertexShader: particleVertexShader,
      fragmentShader: particleFragmentShader,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.NormalBlending,
      toneMapped: false,
    });
    scene.add(new THREE.Points(particleGeometry, particleMaterial));

    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.35);
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      particleUniforms.uAspect.value = width / height;
      particleUniforms.uPixelRatio.value = pixelRatio;
      renderer.render(scene, camera);
    };

    let frameId: number | null = null;
    let lastFrameTime = 0;
    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");

    const renderFrame = (time: number) => {
      const selectedTheme = PROJECTOR_THEMES.find((theme) => theme.id === themeIdRef.current) ?? PROJECTOR_THEMES[0];
      particleUniforms.uTime.value = motionPreference.matches ? 0 : time * 0.001;
      particleUniforms.uTheme.value = PROJECTOR_THEMES.indexOf(selectedTheme);
      particleUniforms.uAccent.value.set(accentRef.current);
      backgroundUniforms.uBackground.value.set(selectedTheme.background);
      renderer.render(scene, camera);
    };

    const animate = (time: number) => {
      if (motionPreference.matches || document.hidden) {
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
      if (!motionPreference.matches && !document.hidden && frameId === null) {
        frameId = window.requestAnimationFrame(animate);
      }
    };
    const handleMotionChange = () => {
      stopAnimation();
      renderFrame(0);
      startAnimation();
    };
    const handleVisibilityChange = () => {
      if (document.hidden) stopAnimation();
      else startAnimation();
    };

    resize();
    renderFrame(0);
    startAnimation();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    motionPreference.addEventListener("change", handleMotionChange);

    return () => {
      stopAnimation();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      motionPreference.removeEventListener("change", handleMotionChange);
      backgroundGeometry.dispose();
      backgroundMaterial.dispose();
      particleGeometry.dispose();
      particleMaterial.dispose();
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" />;
}
