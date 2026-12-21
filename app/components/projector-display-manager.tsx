"use client";

import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";

const OUTPUT_LABEL = "projector-output";
const OUTPUT_URL = "/projector?output=1";
const OPEN_OUTPUT_EVENT = "sermonbridge-open-projector-output";
const STATUS_EVENT = "sermonbridge-projector-output-status";

type ProjectorScreen = Screen & {
  isPrimary: boolean;
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
};

type ScreenDetails = EventTarget & { screens: ProjectorScreen[] };

type MultiScreenWindow = Window & {
  getScreenDetails?: () => Promise<ScreenDetails>;
};

function setProjectorStatus(status: string) {
  window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: status }));
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function ProjectorDisplayManager() {
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("output") === "1") return;

    let active = true;
    let nativeCheckInProgress = false;
    let appliedMonitor = "";
    let browserPopup: Window | null = null;
    let screenPermissionPending = false;
    let screenPermissionDenied = false;
    let screenDetails: ScreenDetails | null = null;
    let screenChangeListener: (() => void) | null = null;

    const stopBrowserScreenWatch = () => {
      if (screenDetails && screenChangeListener) {
        screenDetails.removeEventListener("screenschange", screenChangeListener);
      }
      screenDetails = null;
      screenChangeListener = null;
    };

    const checkNativeDisplays = async () => {
      if (nativeCheckInProgress) return;
      nativeCheckInProgress = true;
      try {
        const { availableMonitors, primaryMonitor } = await import("@tauri-apps/api/window");
        const monitors = await availableMonitors();
        if (!active) return;

        const primary = await primaryMonitor();
        if (!active) return;
        const monitor = primary
          ? monitors.find((item) =>
              item.position.x !== primary.position.x || item.position.y !== primary.position.y,
            )
          : monitors[1];
        if (!monitor) {
          appliedMonitor = "";
          setProjectorStatus("Connect a second display to start projection.");
          return;
        }

        const monitorKey = `${monitor.position.x},${monitor.position.y}:${monitor.size.width}x${monitor.size.height}`;
        const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
        const outputWindow = await WebviewWindow.getByLabel(OUTPUT_LABEL);
        if (!active) return;

        if (outputWindow) {
          if (appliedMonitor !== monitorKey) {
            await outputWindow.setFullscreenOnMonitor(monitor.position);
            appliedMonitor = monitorKey;
          }
          setProjectorStatus("Projector is showing on the external display.");
          return;
        }

        const position = monitor.position.toLogical(monitor.scaleFactor);
        const size = monitor.size.toLogical(monitor.scaleFactor);
        const createdWindow = new WebviewWindow(OUTPUT_LABEL, {
          url: OUTPUT_URL,
          title: "Sermon Bridge Projector",
          x: position.x,
          y: position.y,
          width: size.width,
          height: size.height,
          decorations: false,
          resizable: false,
          focus: false,
        });
        appliedMonitor = monitorKey;
        createdWindow.once("tauri://created", () => {
          void createdWindow.setFullscreenOnMonitor(monitor.position).then(
            () => setProjectorStatus("Projector is showing on the external display."),
            (error: unknown) => {
              console.error("Could not make the projector fullscreen on the external display.", error);
              setProjectorStatus(`Could not open projector output: ${getErrorMessage(error)}`);
            },
          );
        });
        createdWindow.once("tauri://error", (error) => {
          console.error("Could not create the external projector window.", error);
          setProjectorStatus(`Could not open projector output: ${getErrorMessage(error)}`);
        });
      } catch (error) {
        console.error("Could not detect or open an external projector display.", error);
        setProjectorStatus(`Projector output failed: ${getErrorMessage(error)}`);
      } finally {
        nativeCheckInProgress = false;
      }
    };

    const positionBrowserPopup = () => {
      if (!screenDetails || !browserPopup) return;
      if (browserPopup.closed) {
        browserPopup = null;
        stopBrowserScreenWatch();
        return;
      }
      const screen = screenDetails.screens.find((item) => !item.isPrimary);
      if (!screen) {
        setProjectorStatus("Projector is open in a window. Move it to the external display or connect one.");
        return;
      }

      browserPopup.moveTo(screen.availLeft, screen.availTop);
      browserPopup.resizeTo(screen.availWidth, screen.availHeight);
      setProjectorStatus("Projector output opened on the external display.");
    };

    const handleBrowserScreensChange = () => {
      if (!screenDetails) return;
      if (!browserPopup) {
        setProjectorStatus(screenDetails.screens.some((item) => !item.isPrimary)
          ? "Display found. Click Projector output again to open it."
          : "Display access ready. Connect a second display, then click Projector output.");
        return;
      }
      positionBrowserPopup();
    };

    const openManualProjector = () => {
      if (browserPopup && !browserPopup.closed) {
        browserPopup.focus();
        return;
      }
      if (browserPopup && browserPopup.closed) {
        browserPopup = null;
        stopBrowserScreenWatch();
      }

      const popup = window.open(
        `${window.location.origin}${OUTPUT_URL}`,
        OUTPUT_LABEL,
        "popup,width=1280,height=800",
      );
      if (!popup) {
        setProjectorStatus("Allow pop-ups to open the projector output window.");
        return;
      }
      browserPopup = popup;
      if (screenDetails) positionBrowserPopup();
      else setProjectorStatus("Projector is open in a window. Move it to the external display.");
    };

    const openBrowserOutput = () => {
      const screenWindow = window as MultiScreenWindow;
      if (!screenWindow.getScreenDetails) {
        openManualProjector();
        return;
      }
      if (screenPermissionDenied) {
        openManualProjector();
        return;
      }

      if (!screenDetails) {
        if (screenPermissionPending) {
          setProjectorStatus("Waiting for display permission.");
          return;
        }
        screenPermissionPending = true;
        try {
          void screenWindow.getScreenDetails().then((details) => {
            if (!active) return;
            screenDetails = details;
            screenChangeListener = handleBrowserScreensChange;
            screenDetails.addEventListener("screenschange", screenChangeListener);
            handleBrowserScreensChange();
          }).catch((error: unknown) => {
            screenPermissionDenied = true;
            console.warn("Display access was denied; use the projector window and move it manually.", error);
            setProjectorStatus("Display access was denied. Click Projector output again to open it and move it manually.");
          }).finally(() => {
            screenPermissionPending = false;
          });
        } catch (error) {
          screenPermissionPending = false;
          screenPermissionDenied = true;
          console.warn("Display access could not be requested; use the projector window and move it manually.", error);
          setProjectorStatus("Display access could not be requested. Click Projector output again to open it manually.");
        }
        return;
      }

      if (browserPopup && !browserPopup.closed && screenDetails) {
        positionBrowserPopup();
        return;
      }
      openManualProjector();
    };

    const openOutputListener = () => {
      if (isTauri()) {
        void checkNativeDisplays();
      } else {
        void openBrowserOutput();
      }
    };
    window.addEventListener(OPEN_OUTPUT_EVENT, openOutputListener);

    let monitorTimer: number | null = null;
    if (isTauri()) {
      void checkNativeDisplays();
      monitorTimer = window.setInterval(() => void checkNativeDisplays(), 2500);
    }

    return () => {
      active = false;
      window.removeEventListener(OPEN_OUTPUT_EVENT, openOutputListener);
      if (monitorTimer !== null) window.clearInterval(monitorTimer);
      stopBrowserScreenWatch();
    };
  }, []);

  return null;
}
