import { useEffect, useRef } from 'react';

/**
 * CLOSE ON ESCAPE.
 *
 * A sheet that cannot be closed with the keyboard is a sheet that keeps the
 * person in it: the only way out is the cross in the corner. The handler is
 * kept in a ref, so a parent that hands a new closure every render does not
 * attach a new listener every render.
 */
export function useEscapeToClose(onClose?: () => void) {
  const handler = useRef(onClose);
  handler.current = onClose;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (!handler.current) return;
      event.stopPropagation();
      handler.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
