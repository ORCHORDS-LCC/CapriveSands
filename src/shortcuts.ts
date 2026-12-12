/**
 * THE ACCELERATOR THE SETTINGS NAME.
 *
 * The terminate-all hotkey is a setting, and a setting that is not read is a
 * lie - so the console matches the keys of the accelerator it is given, and
 * shows it the way the platform writes it.
 *
 * `Ctrl` in an accelerator means the command key on macOS and the control key
 * everywhere else, which is what the console's own shortcut has always meant
 * by it.
 */

interface ParsedAccelerator {
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

/** IS THIS A MAC? The command key stands in for the control key there. */
function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform ?? nav.platform ?? '';
  return /mac/i.test(platform) || /macintosh/i.test(nav.userAgent ?? '');
}

function parseAccelerator(accelerator: string): ParsedAccelerator | null {
  const parts = accelerator
    .split('+')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return null;

  const key = parts.pop() ?? '';
  if (!key) return null;

  const parsed: ParsedAccelerator = {
    mod: false,
    ctrl: false,
    meta: false,
    alt: false,
    shift: false,
    key,
  };
  for (const part of parts) {
    if (part === 'ctrl' || part === 'commandorcontrol' || part === 'cmdorctrl') parsed.mod = true;
    else if (part === 'control') parsed.ctrl = true;
    else if (part === 'cmd' || part === 'command' || part === 'super' || part === 'meta') parsed.meta = true;
    else if (part === 'alt' || part === 'option') parsed.alt = true;
    else if (part === 'shift') parsed.shift = true;
  }
  return parsed;
}

/** DOES THIS KEY EVENT MATCH THE ACCELERATOR? */
export function acceleratorMatches(event: KeyboardEvent, accelerator: string): boolean {
  const parsed = parseAccelerator(accelerator);
  if (!parsed) return false;
  if (event.key.toLowerCase() !== parsed.key) return false;
  if (parsed.shift !== event.shiftKey) return false;
  if (parsed.alt !== event.altKey) return false;

  const mac = isMac();
  if (parsed.mod) {
    // `Ctrl` means the command key on macOS and the control key elsewhere, so
    // the other one must not be held at the same time.
    const modPressed = mac ? event.metaKey : event.ctrlKey;
    const otherPressed = mac ? event.ctrlKey : event.metaKey;
    if (!modPressed || otherPressed) return false;
  } else {
    if (parsed.ctrl !== event.ctrlKey) return false;
    if (parsed.meta !== event.metaKey) return false;
  }
  return true;
}

/** THE ACCELERATOR, WRITTEN THE WAY THE PLATFORM WRITES IT. */
export function formatAccelerator(accelerator: string): string {
  const parsed = parseAccelerator(accelerator);
  if (!parsed) return '';
  const parts: string[] = [];
  if (parsed.mod) parts.push(isMac() ? '⌘' : 'Ctrl');
  if (parsed.ctrl) parts.push('Ctrl');
  if (parsed.meta) parts.push(isMac() ? '⌘' : 'Win');
  if (parsed.alt) parts.push(isMac() ? '⌥' : 'Alt');
  if (parsed.shift) parts.push(isMac() ? '⇧' : 'Shift');
  parts.push(parsed.key.length === 1 ? parsed.key.toUpperCase() : parsed.key);
  return parts.join(isMac() ? '' : '+');
}
