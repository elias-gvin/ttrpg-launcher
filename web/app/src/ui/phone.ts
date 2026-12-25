import { useEffect, useState } from 'react';

// Only the layout follows live changes in viewport size.
const PHONE_QUERY = '(max-width: 700px), (max-height: 480px)';

export function isTouchPhone() {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && matchMedia(PHONE_QUERY).matches;
}

export function usePhoneLayout(): boolean {
  const [narrow, setNarrow] = useState(() => typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia(PHONE_QUERY);
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}
