import { useState } from 'react';
import type { Developer } from '@shared/types/domain';

export function DeveloperAvatar({ developer }: { developer: Developer }) {
  const [failed, setFailed] = useState<string>();
  const initials = developer.displayName.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  const color = /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(developer.accentColor) ? developer.accentColor : '#e8913a';
  const src = developer.avatarUrl;
  return src && /^(https:\/\/|data:image\/)/i.test(src) && src !== failed
    ? <img className="developer-avatar" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
    : <span className="developer-avatar" aria-hidden="true" style={{ color, backgroundColor: 'color-mix(in srgb, ' + color + ' 13%, #171a22)' }}>{initials}</span>;
}
