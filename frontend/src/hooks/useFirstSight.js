import { useEffect, useState } from "react";

/** True once the element has been on screen; stays false where the browser cannot tell. */
export function useFirstSight(ref, ready) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!ready || seen || !ref.current || !window.IntersectionObserver) return undefined;
    const observer = new window.IntersectionObserver(([entry]) => { if (entry.isIntersecting) setSeen(true); }, { threshold: 0.4 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, ready, seen]);
  return seen;
}
