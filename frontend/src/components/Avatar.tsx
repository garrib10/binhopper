import { useState } from 'react';
import { initials } from '../account';
import { photoUrl } from '../photo';

/** The round avatar: the profile photo when there is one, otherwise initials (#145).
 *  Decorative: the name or the link around it says whose it is. */
export function Avatar({ username, photo, className = '' }: { username: string; photo?: number | null; className?: string }) {
  const [failed, setFailed] = useState<number | null>(null);  // fall back to initials if the image won't load
  const version = photo ?? null;
  const show = version !== null && failed !== version;
  return <span className={`avatar ${className}`.trim()} aria-hidden="true">
    {show ? <img src={photoUrl(version)} alt="" onError={() => setFailed(version)} /> : initials(username)}
  </span>;
}
