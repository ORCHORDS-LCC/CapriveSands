import { useEffect, useState } from 'react';

/**
 * THE DESKTOP BRIDGE.
 *
 * The desktop app runs the console inside Electron, and Electron can do two
 * things the web build cannot: show a recovered file in the file manager, and
 * say which runtime it is. The preload publishes both, and the web build has
 * neither - so every caller asks the bridge first and does nothing when it is
 * not there. Nothing here is required for the console to work.
 */
export interface DesktopInfo {
  isElectron: boolean;
  electronVersion: string;
  platform: string;
  arch: string;
}

export interface CapriveSandsDesktop {
  isElectron: boolean;
  revealPath: (targetPath: string) => Promise<boolean>;
  quitApp: () => Promise<boolean>;
  getDesktopInfo: () => Promise<DesktopInfo>;
}

declare global {
  interface Window {
    capriveSandsDesktop?: CapriveSandsDesktop;
  }
}

/** The bridge, when the app runs in the desktop shell. */
export function desktopBridge(): CapriveSandsDesktop | undefined {
  return typeof window === 'undefined' ? undefined : window.capriveSandsDesktop;
}

/**
 * SHOW A FILE IN THE FILE MANAGER.
 *
 * The desktop app answers false for a path outside its own folder, so a
 * refused path is a refusal and not a crash.
 */
export async function revealInFileManager(targetPath: string): Promise<boolean> {
  const bridge = desktopBridge();
  if (!bridge) return false;
  try {
    return await bridge.revealPath(targetPath);
  } catch {
    return false;
  }
}

/** END THE DESKTOP APP. The web build cannot, and says so. */
export async function quitApp(): Promise<boolean> {
  const bridge = desktopBridge();
  if (!bridge) return false;
  try {
    return await bridge.quitApp();
  } catch {
    return false;
  }
}

/** WHAT RUNTIME THIS IS, once it has answered. */
export function useDesktopInfo(): DesktopInfo | null {
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  useEffect(() => {
    const bridge = desktopBridge();
    if (!bridge) return undefined;
    let alive = true;
    bridge
      .getDesktopInfo()
      .then((answer) => {
        if (alive) setInfo(answer);
      })
      .catch(() => {
        if (alive) setInfo(null);
      });
    return () => {
      alive = false;
    };
  }, []);
  return info;
}
