"use client";

import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";

const heroImages = [
  "/sermon-bible-hero.jpg",
  "/sermon-worship-hero.jpg",
  "/sermon-prayer-hero.jpg",
  "/sermon-congregation-hero.jpg",
] as const;

export function HeroBackground() {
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
    </div>
  );
}
