"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

type LetterState = {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  scale: number;
  rotation: THREE.Vector3;
  rotationSpeed: THREE.Vector3;
  phase: number;
};

const defaultLetterCharacters = ["A", "B", "C", "H", "I", "L", "M", "N", "R", "S", "T", "W", "α", "Ω"];

function createLetterTexture(character: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) return null;

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.shadowColor = "rgba(255, 210, 126, 0.42)";
  context.shadowBlur = 18;
  context.fillStyle = "#f1d49a";
  context.font = "700 190px Georgia, serif";
  context.fillText(character, 128, 142);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function GoldenTypographyAnimation({ symbol }: { symbol?: string } = {}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch (error) {
      console.error("Could not initialize the golden typography animation.", error);
      return;
    }

    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 80);
    camera.position.set(0, 0, 11);

    const field = new THREE.Group();
    scene.add(field);

    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const narrowViewport = window.matchMedia("(max-width: 639px)");
    const particleCount = narrowViewport.matches ? 900 : window.innerWidth < 1200 ? 1500 : 2400;
    const letterCount = narrowViewport.matches ? 18 : window.innerWidth < 1200 ? 30 : 48;

    let randomSeed = 781923;
    const random = () => {
      randomSeed = (randomSeed * 1664525 + 1013904223) >>> 0;
      return randomSeed / 4294967296;
    };

    const particlePositions = new Float32Array(particleCount * 3);
    const particleSizes = new Float32Array(particleCount);
    const particleSeeds = new Float32Array(particleCount);
    const particleVelocity: THREE.Vector3[] = [];

    for (let index = 0; index < particleCount; index++) {
      const angle = random() * Math.PI * 2;
      const radius = 0.35 + Math.pow(random(), 0.58) * 6.2;
      const depth = 2.5 - random() * 16;
      particlePositions[index * 3] = Math.cos(angle) * radius;
      particlePositions[index * 3 + 1] = Math.sin(angle) * radius * 0.72;
      particlePositions[index * 3 + 2] = depth;
      particleSizes[index] = 0.018 + random() * 0.07;
      particleSeeds[index] = random();
      particleVelocity.push(new THREE.Vector3(
        Math.cos(angle) * (0.018 + random() * 0.045),
        Math.sin(angle) * (0.012 + random() * 0.03),
        0.22 + random() * 0.48,
      ));
    }

    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    particleGeometry.setAttribute("aSize", new THREE.BufferAttribute(particleSizes, 1));
    particleGeometry.setAttribute("aSeed", new THREE.BufferAttribute(particleSeeds, 1));

    const particleMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: 1 },
        uTime: { value: 0 },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aSeed;
        uniform float uPixelRatio;
        uniform float uTime;
        varying float vAlpha;
        varying float vSeed;
        void main() {
          vec3 animated = position;
          animated.xy += vec2(
            sin(uTime * 0.22 + aSeed * 19.0) * 0.035,
            cos(uTime * 0.18 + aSeed * 23.0) * 0.025
          );
          vec4 viewPosition = modelViewMatrix * vec4(animated, 1.0);
          float depthScale = clamp(13.0 / max(2.0, -viewPosition.z), 0.28, 2.0);
          gl_Position = projectionMatrix * viewPosition;
          gl_PointSize = aSize * depthScale * uPixelRatio * 70.0;
          vAlpha = clamp((13.0 + viewPosition.z) / 15.0, 0.08, 0.95);
          vSeed = aSeed;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        varying float vSeed;
        void main() {
          vec2 point = gl_PointCoord - 0.5;
          float radius = length(point);
          float core = 1.0 - smoothstep(0.02, 0.48, radius);
          vec3 amber = vec3(1.0, 0.68, 0.28);
          vec3 paleGold = vec3(1.0, 0.91, 0.65);
          vec3 color = mix(amber, paleGold, step(0.72, vSeed));
          gl_FragColor = vec4(color, core * vAlpha);
        }
      `,
    });
    const particles = new THREE.Points(particleGeometry, particleMaterial);
    particles.frustumCulled = false;
    field.add(particles);

    const streakCount = narrowViewport.matches ? 38 : 72;
    const streakPositions = new Float32Array(streakCount * 6);
    for (let index = 0; index < streakCount; index++) {
      const angle = random() * Math.PI * 2;
      const radius = 0.8 + random() * 5.8;
      const z = random() * -14 + 1;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius * 0.72;
      const length = 0.12 + random() * 0.48;
      streakPositions[index * 6] = x;
      streakPositions[index * 6 + 1] = y;
      streakPositions[index * 6 + 2] = z;
      streakPositions[index * 6 + 3] = x * (1 + length * 0.06);
      streakPositions[index * 6 + 4] = y * (1 + length * 0.06);
      streakPositions[index * 6 + 5] = z - length * 3.2;
    }
    const streakGeometry = new THREE.BufferGeometry();
    streakGeometry.setAttribute("position", new THREE.BufferAttribute(streakPositions, 3));
    const streakMaterial = new THREE.LineBasicMaterial({
      color: 0xe4b967,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const streaks = new THREE.LineSegments(streakGeometry, streakMaterial);
    streaks.frustumCulled = false;
    field.add(streaks);

    const letterStates: LetterState[] = [];
    const letterObjects: THREE.Sprite[] = [];
    const letterCharacters = symbol ? [symbol] : defaultLetterCharacters;
    const textures: THREE.CanvasTexture[] = [];

    for (let index = 0; index < letterCount; index++) {
      const character = letterCharacters[index % letterCharacters.length];
      let texture = textures[letterCharacters.indexOf(character)];
      if (!texture) {
        const createdTexture = createLetterTexture(character);
        if (!createdTexture) continue;
        texture = createdTexture;
        textures[letterCharacters.indexOf(character)] = texture;
      }

      const angle = random() * Math.PI * 2;
      const radius = 1 + random() * 5.3;
      const state: LetterState = {
        position: new THREE.Vector3(
          Math.cos(angle) * radius,
          Math.sin(angle) * radius * 0.72,
          2 - random() * 13,
        ),
        velocity: new THREE.Vector3(
          Math.cos(angle) * (0.018 + random() * 0.022),
          Math.sin(angle) * (0.012 + random() * 0.018),
          0.12 + random() * 0.19,
        ),
        scale: 0.32 + random() * 0.7,
        rotation: new THREE.Vector3(random() * 0.5, random() * Math.PI, random() * 0.7),
        rotationSpeed: new THREE.Vector3(
          (random() - 0.5) * 0.008,
          (random() - 0.5) * 0.014,
          (random() - 0.5) * 0.01,
        ),
        phase: random() * Math.PI * 2,
      };
      letterStates.push(state);

      const material = new THREE.SpriteMaterial({
        map: texture,
        color: index % 7 === 0 ? 0xffd78a : 0xe8c37c,
        transparent: true,
        opacity: 0.48 + random() * 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const sprite = new THREE.Sprite(material);
      sprite.position.copy(state.position);
      sprite.scale.setScalar(state.scale);
      sprite.frustumCulled = false;
      field.add(sprite);
      letterObjects.push(sprite);
    }

    const ambientLight = new THREE.AmbientLight(0xdca85d, 0.32);
    const keyLight = new THREE.DirectionalLight(0xffdc9a, 2.1);
    keyLight.position.set(-4, 5, 8);
    scene.add(ambientLight, keyLight);

    let pointerX = 0;
    let pointerY = 0;
    let dragX = 0;
    let dragY = 0;
    let velocityX = 0;
    let velocityY = 0;
    let dragging = false;
    let previousPointerX = 0;
    let previousPointerY = 0;
    let frameId: number | null = null;
    let isInView = true;
    let lastFrameTime = 0;

    const resize = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width <= 0 || height <= 0) return;

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, width < 640 ? 1.15 : 1.5));
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      particleMaterial.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.5);
    };

    const resetParticle = (index: number) => {
      const angle = random() * Math.PI * 2;
      const radius = 0.5 + Math.pow(random(), 0.65) * 5.8;
      particlePositions[index * 3] = Math.cos(angle) * radius;
      particlePositions[index * 3 + 1] = Math.sin(angle) * radius * 0.72;
      particlePositions[index * 3 + 2] = -13.5;
    };

    const resetLetter = (index: number) => {
      const state = letterStates[index];
      const angle = random() * Math.PI * 2;
      const radius = 1 + random() * 5;
      state.position.set(
        Math.cos(angle) * radius,
        Math.sin(angle) * radius * 0.72,
        -12,
      );
      state.scale = 0.32 + random() * 0.7;
    };

    const onPointerMove = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect();
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const x = (event.clientX - bounds.left) / Math.max(width, 1);
      const y = (event.clientY - bounds.top) / Math.max(height, 1);
      pointerX = (x - 0.5) * 2;
      pointerY = (y - 0.5) * 2;

      if (dragging) {
        const deltaX = event.clientX - previousPointerX;
        const deltaY = event.clientY - previousPointerY;
        velocityX = deltaX * 0.0018;
        velocityY = deltaY * 0.0018;
        dragX += deltaX * 0.004;
        dragY += deltaY * 0.004;
        previousPointerX = event.clientX;
        previousPointerY = event.clientY;
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      dragging = true;
      previousPointerX = event.clientX;
      previousPointerY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    };

    const onPointerUp = (event: PointerEvent) => {
      dragging = false;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };

    const onPointerLeave = () => {
      if (!dragging) {
        pointerX = 0;
        pointerY = 0;
      }
    };

    const renderFrame = (time: number) => {
      const seconds = time * 0.001;
      particleMaterial.uniforms.uTime.value = seconds;

      for (let index = 0; index < particleCount; index++) {
        particlePositions[index * 3] += particleVelocity[index].x * (motionPreference.matches ? 0 : 1);
        particlePositions[index * 3 + 1] += particleVelocity[index].y * (motionPreference.matches ? 0 : 1);
        particlePositions[index * 3 + 2] += particleVelocity[index].z * (motionPreference.matches ? 0 : 0.55);
        if (particlePositions[index * 3 + 2] > 6) resetParticle(index);
      }
      particleGeometry.attributes.position.needsUpdate = true;

      for (let index = 0; index < streakCount; index++) {
        streakPositions[index * 6 + 2] += motionPreference.matches ? 0 : 0.045;
        streakPositions[index * 6 + 5] += motionPreference.matches ? 0 : 0.045;
        if (streakPositions[index * 6 + 2] > 5) {
          streakPositions[index * 6 + 2] = -13;
          streakPositions[index * 6 + 5] = -13.5;
        }
      }
      streakGeometry.attributes.position.needsUpdate = true;

      letterObjects.forEach((sprite, index) => {
        const state = letterStates[index];
        if (!motionPreference.matches) {
          state.position.addScaledVector(state.velocity, 0.7);
          state.rotation.x += state.rotationSpeed.x;
          state.rotation.y += state.rotationSpeed.y;
          state.rotation.z += state.rotationSpeed.z;
        }
        if (state.position.z > 7) resetLetter(index);

        const depthScale = THREE.MathUtils.clamp(11 / (13 - state.position.z), 0.45, 2.2);
        sprite.position.copy(state.position);
        sprite.position.x += Math.sin(seconds * 0.45 + state.phase) * 0.04;
        sprite.position.y += Math.cos(seconds * 0.38 + state.phase) * 0.035;
        sprite.scale.setScalar(state.scale * depthScale);
        sprite.material.rotation = state.rotation.z;
        sprite.rotation.set(state.rotation.x, state.rotation.y, state.rotation.z);
        const fade = THREE.MathUtils.smoothstep(state.position.z, -11, 6);
        sprite.material.opacity = THREE.MathUtils.lerp(0.12, 0.9, fade);
      });

      if (!dragging) {
        dragX += velocityX;
        dragY += velocityY;
        velocityX *= 0.92;
        velocityY *= 0.92;
      }
      if (!motionPreference.matches) {
        dragX += 0.00018;
      }

      field.rotation.y += (dragX + pointerX * 0.08 - field.rotation.y) * 0.035;
      field.rotation.x += (dragY - pointerY * 0.055 - field.rotation.x) * 0.035;
      camera.position.x += (pointerX * 0.32 - camera.position.x) * 0.025;
      camera.position.y += (-pointerY * 0.22 - camera.position.y) * 0.025;
      camera.lookAt(0, 0, -2);

      renderer.render(scene, camera);
    };

    const animate = (time: number) => {
      if (document.hidden || !isInView) {
        frameId = null;
        return;
      }
      if (time - lastFrameTime >= (window.innerWidth < 640 ? 1000 / 24 : 1000 / 40)) {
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
      if (!document.hidden && isInView && frameId === null) {
        frameId = window.requestAnimationFrame(animate);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) stopAnimation();
      else startAnimation();
    };
    const handleMotionChange = () => {
      stopAnimation();
      renderFrame(performance.now());
      if (!motionPreference.matches) startAnimation();
    };

    const intersectionObserver = new IntersectionObserver(([entry]) => {
      isInView = entry?.isIntersecting ?? true;
      if (isInView) startAnimation();
      else stopAnimation();
    });

    resize();
    intersectionObserver.observe(canvas);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    canvas.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    motionPreference.addEventListener("change", handleMotionChange);
    startAnimation();

    return () => {
      stopAnimation();
      intersectionObserver.disconnect();
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      motionPreference.removeEventListener("change", handleMotionChange);

      particleGeometry.dispose();
      particleMaterial.dispose();
      streakGeometry.dispose();
      streakMaterial.dispose();
      letterObjects.forEach((sprite) => {
        sprite.material.dispose();
      });
      textures.forEach((texture) => texture.dispose());
      renderer.dispose();
    };
  }, [symbol]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-auto absolute bottom-[-2%] right-[-2%] top-[-2%] z-20 w-[58%] overflow-hidden sm:w-[52%] lg:right-0 lg:w-[47%]"
    >
      <canvas
        ref={canvasRef}
        className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
      />
    </div>
  );
}
