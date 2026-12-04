// Shows the photoreal teacher when the add-on is on and a provider works; otherwise the 3D avatar.
import { useEffect, useRef, useState } from 'react';
import { Avatar, type AvatarProps } from './Avatar';
import { getPhotorealProvider, resolveAvatarMode, type PhotorealSession } from './photoreal';

export interface AvatarStageProps extends AvatarProps { photorealAddon?: boolean; providerChoice?: string | null; providerId?: string | null }

export function AvatarStage({ photorealAddon, providerChoice, providerId, ...avatar }: AvatarStageProps) {
  const provider = getPhotorealProvider(providerId ?? 'stub');
  const [failed, setFailed] = useState(false);
  const mode = resolveAvatarMode({ photorealAddon, providerChoice, provider, failed });
  const video = useRef<HTMLVideoElement>(null);
  const session = useRef<PhotorealSession | null>(null);

  useEffect(() => {
    if (mode !== 'photoreal') return;
    const ctl = new AbortController();
    let closed = false;
    provider.open({ persona: avatar.config.name, signal: ctl.signal }).then((s) => {
      if (closed) { s.close(); return; }
      session.current = s;
      if (video.current) { video.current.srcObject = s.stream; void video.current.play().catch(() => setFailed(true)); }
    }).catch(() => setFailed(true)); // any problem → quietly use the 3D teacher
    return () => { closed = true; ctl.abort(); session.current?.close(); session.current = null; };
  }, [mode, provider]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { session.current?.setMouth?.(avatar.mouth); }, [avatar.mouth]);

  if (mode === 'photoreal') return <video ref={video} className={avatar.className} style={{ width: '100%', height: '100%', objectFit: 'cover', ...avatar.style }} muted playsInline aria-label={`${avatar.config.name} teaching`} />;
  return <Avatar {...avatar} />;
}
