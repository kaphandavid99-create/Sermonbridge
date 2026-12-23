"use client";

import { useEffect, useRef, useState } from "react";
import { ProjectorThreeBackdrop } from "./projector-three-backdrop";
import type { ProjectorThemeId } from "@/lib/projector-themes";

type ProjectorThemePreviewProps = {
  themeId: ProjectorThemeId;
  accent: string;
};

export function ProjectorThemePreview({ themeId, accent }: ProjectorThemePreviewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting);
    }, { rootMargin: "120px" });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="absolute inset-0">
      {visible && <ProjectorThreeBackdrop themeId={themeId} accent={accent} />}
    </div>
  );
}
