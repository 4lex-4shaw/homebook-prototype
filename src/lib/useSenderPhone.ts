import { useEffect, useState } from 'react';
import { knownAccountPhone, sessionAccountPhone } from './signupPhone';

/** Sender phone for invites: session Auth/metadata phone first, then the local key. */
export function useSenderPhone(): [string, (phone: string) => void] {
  const [phone, setPhone] = useState(() => knownAccountPhone());
  useEffect(() => {
    let stop = false;
    void sessionAccountPhone().then((value) => {
      if (!stop && value) setPhone(value);
    });
    return () => {
      stop = true;
    };
  }, []);
  return [phone, setPhone];
}
