"use client";

import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

const heroImages = [
  "/sermon-bible-hero.jpg",
  "/sermon-worship-hero.jpg",
  "/sermon-prayer-hero.jpg",
  "/sermon-congregation-hero.jpg",
] as const;

export function HeroBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const shouldReduceMotion = useReducedMotion();
  const activeImage = heroImages[activeIndex];

  useEffect(() => {
    if (shouldReduceMotion) return;

    const interval = window.setInterval(() => {
      setActiveIndex((index) => (index + 1) % heroImages.length);
    }, 15_000);

    return () => window.clearInterval(interval);
  }, [shouldReduceMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: false,
        powerPreference: "low-power",
      });
    } catch (error) {
      console.error("Could not initialize the Overview hero animation.", error);
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 40);
    camera.position.z = 12;

    const particleField = new THREE.Group();
    scene.add(particleField);

    const particleGeometry = new THREE.OctahedronGeometry(1, 0);
    const goldMaterial = new THREE.MeshBasicMaterial({
      color: 0xe6d2a1,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      toneMapped: false,
    });
    const sageMaterial = new THREE.MeshBasicMaterial({
      color: 0xc3d1c2,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      toneMapped: false,
    });
    const particleCount = 64;
    const goldStates: Array<{
      x: number;
      y: number;
      z: number;
      size: number;
      phase: number;
      speed: number;
      rotation: number;
    }> = [];
    const sageStates: typeof goldStates = [];
    let randomSeed = 14321;
    const random = () => {
      randomSeed = (randomSeed * 16807) % 2147483647;
      return (randomSeed - 1) / 2147483646;
    };
    for (let index = 0; index < particleCount; index++) {
      const progress = random();
      const angle = progress * Math.PI * 3.4 + (random() - 0.5) * 0.36;
      const radius = 0.52 + progress * 1.28 + random() * 0.12;
      const particle = {
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius * 0.78,
        z: (random() - 0.5) * 0.44,
        size: 0.045 + random() * 0.055,
        phase: random() * Math.PI * 2,
        speed: 0.12 + random() * 0.16,
        rotation: random() * Math.PI,
      };
      (index % 2 === 0 ? goldStates : sageStates).push(particle);
    }

    const goldParticles = new THREE.InstancedMesh(particleGeometry, goldMaterial, goldStates.length);
    const sageParticles = new THREE.InstancedMesh(particleGeometry, sageMaterial, sageStates.length);
    goldParticles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    sageParticles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    goldParticles.frustumCulled = false;
    sageParticles.frustumCulled = false;
    particleField.add(goldParticles, sageParticles);
    const particleTransform = new THREE.Object3D();
    let activeParticleCount = particleCount;
    let frameInterval = 1000 / 30;

    const updateParticles = (
      states: typeof goldStates,
      mesh: THREE.InstancedMesh,
      visibleCount: number,
      seconds: number,
    ) => {
      mesh.count = visibleCount;
      for (let index = 0; index < visibleCount; index++) {
        const particle = states[index];
        const drift = seconds * particle.speed + particle.phase;
        const twinkle = 0.82 + Math.sin(drift * 1.4) * 0.18;
        particleTransform.position.set(
          particle.x + Math.sin(drift) * 0.045,
          particle.y + Math.cos(drift * 0.74) * 0.055,
          particle.z,
        );
        particleTransform.rotation.set(0.55, 0, particle.rotation + drift * 0.45);
        particleTransform.scale.setScalar(particle.size * twinkle);
        particleTransform.updateMatrix();
        mesh.setMatrixAt(index, particleTransform.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frameId: number | null = null;
    let lastFrameTime = 0;
    let isInView = true;

    const renderFrame = (time: number) => {
      const seconds = time * 0.001;
      const goldCount = Math.ceil(activeParticleCount / 2);
      const sageCount = Math.floor(activeParticleCount / 2);
      updateParticles(goldStates, goldParticles, goldCount, seconds);
      updateParticles(sageStates, sageParticles, sageCount, seconds);
      particleField.rotation.z = Math.sin(seconds * 0.08) * 0.025;
      renderer.render(scene, camera);
    };

    const animate = (time: number) => {
      if (motionPreference.matches || document.hidden || !isInView) {
        frameId = null;
        return;
      }
      if (time - lastFrameTime >= frameInterval) {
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
      if (!motionPreference.matches && !document.hidden && isInView && frameId === null) {
        frameId = window.requestAnimationFrame(animate);
      }
    };

    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;

      const aspect = width / height;
      const halfHeight = 2.1;
      camera.left = -halfHeight * aspect;
      camera.right = halfHeight * aspect;
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.updateProjectionMatrix();

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, width < 640 ? 1.1 : 1.35));
      renderer.setSize(width, height, false);

      const scale = Math.min(1, aspect / 2.2);
      particleField.position.set(aspect * 0.72, 0, 0);
      particleField.scale.setScalar(scale);
      activeParticleCount = width < 420 ? 30 : width < 768 ? 44 : 64;
      frameInterval = width < 640 ? 1000 / 24 : 1000 / 30;
      renderFrame(0);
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

    const intersectionObserver = new IntersectionObserver(([entry]) => {
      isInView = entry?.isIntersecting ?? true;
      if (isInView) startAnimation();
      else stopAnimation();
    });

    resize();
    intersectionObserver.observe(canvas);
    startAnimation();
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    motionPreference.addEventListener("change", handleMotionChange);

    return () => {
      stopAnimation();
      intersectionObserver.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      motionPreference.removeEventListener("change", handleMotionChange);
      particleGeometry.dispose();
      goldMaterial.dispose();
      sageMaterial.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[26px]">
      <AnimatePresence initial={false} mode="sync">
        <motion.div
          key={activeImage}
          className="absolute inset-0"
          initial={shouldReduceMotion ? false : { opacity: 0, scale: 1.04 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.02 }}
          transition={{ duration: shouldReduceMotion ? 0 : 1.8, ease: "easeInOut" }}
        >
          <Image
            src={activeImage}
            alt=""
            fill
            loading="eager"
            unoptimized
            sizes="(max-width: 1024px) 100vw, 1440px"
            className="object-cover object-center"
          />
        </motion.div>
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-r from-[#10251e]/95 via-[#10251e]/78 to-[#10251e]/38" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_76%_48%,rgba(196,174,124,0.16),transparent_38%)]" />
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full opacity-90" />
    </div>
  );
}
