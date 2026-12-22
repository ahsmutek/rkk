import { useEffect, useState } from 'react';
import copy from 'consts/copy';

const DELAY_MS = 1500;

/** Stays empty unless loading takes noticeably long. */
export function LoadingNotice({ className }: { className?: string }) {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <p role="status" className={className}>
      {isSlow && copy.loading}
    </p>
  );
}
