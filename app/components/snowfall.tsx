"use client";

import { motion, useReducedMotion } from "framer-motion";

const lightMotes = Array.from({ length: 14 }, (_, index) => index);

export function Snowfall() {
  const shouldReduceMotion = useReducedMotion();

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      <motion.div
        className="absolute -left-[12%] top-[-35%] h-[150%] w-[42%] origin-bottom-right bg-[linear-gradient(115deg,transparent_18%,rgba(238,215,161,0.12)_48%,transparent_78%)] blur-[2px]"
        animate={shouldReduceMotion ? undefined : {
          opacity: [0.3, 0.62, 0.38, 0.3],
          rotate: [-4, 3, -1, -4],
          x: ["-3%", "7%", "-1%", "-3%"],
        }}
        transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="absolute right-[8%] top-[8%] h-36 w-36 rounded-full bg-[#e7d69e]/10 blur-[42px]"
        animate={shouldReduceMotion ? undefined : {
          opacity: [0.2, 0.55, 0.25],
          scale: [0.82, 1.12, 0.82],
          x: [0, 18, 0],
          y: [0, -8, 0],
        }}
        transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
      />
      {lightMotes.map((mote) => (
        <motion.span
          key={mote}
          className="absolute rounded-full bg-[#fff2bd]"
          initial={{ opacity: 0 }}
          animate={shouldReduceMotion ? { opacity: 0 } : {
            opacity: [0, 0.18, 0.55, 0.18, 0],
            x: [0, 8, 18, 28, 38],
            y: [0, -12, 8, -8, -20],
          }}
          transition={shouldReduceMotion ? { duration: 0 } : {
            duration: 9 + (mote % 5),
            delay: -((mote * 1.43) % 12),
            repeat: Infinity,
            ease: "easeInOut",
          }}
          style={{
            left: `${(mote * 37 + 9) % 96}%`,
            top: `${(mote * 29 + 17) % 82}%`,
            width: mote % 4 === 0 ? 2 : 1,
            height: mote % 4 === 0 ? 2 : 1,
            boxShadow: "0 0 8px 2px rgba(255, 242, 189, 0.38)",
          }}
        />
      ))}
    </div>
  );
}
