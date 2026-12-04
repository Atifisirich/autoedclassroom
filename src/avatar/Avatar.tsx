// The AI teacher's face on the board: a stylised 3D figure drawn on the device with Three.js (no model files,
// no per-minute cost). Falls back to a simple drawn face when the panel has no 3D graphics.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export type AvatarGesture = 'idle' | 'point' | 'nod' | 'think';
export interface AvatarConfig { name: string; skin: string; accent: string }
export interface AvatarProps { mouth: number; gesture: AvatarGesture; speaking: boolean; config: AvatarConfig; className?: string; style?: React.CSSProperties }

const DEFAULT_SKIN = '#c98d62';
const DEFAULT_ACCENT = '#2f6fed';
const HAIR = '#2a1b12';

function safeColour(value: string | undefined, fallback: string): THREE.Color {
  const c = new THREE.Color(fallback);
  if (value && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim())) c.set(value.trim());
  return c;
}
const clamp01 = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);
/** Frame-rate independent smoothing toward a target. */
const ease = (cur: number, target: number, speed: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-speed * dt));

interface Rig {
  root: THREE.Group; torso: THREE.Mesh; headPivot: THREE.Group; mouth: THREE.Mesh; eyes: THREE.Group[]; pupils: THREE.Mesh[]; brows: THREE.Mesh[];
  armBoard: { shoulder: THREE.Group; elbow: THREE.Group }; armOther: { shoulder: THREE.Group; elbow: THREE.Group };
  skin: THREE.MeshLambertMaterial; accent: THREE.MeshLambertMaterial; accentDark: THREE.MeshLambertMaterial;
}

function buildArm(side: 1 | -1, skin: THREE.Material, sleeve: THREE.Material) {
  const shoulder = new THREE.Group();
  shoulder.position.set(side * 0.56, 0.9, 0);
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.1, 0.55, 12), sleeve);
  upper.position.y = -0.275;
  shoulder.add(upper);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10), sleeve);
  shoulder.add(cap);
  const elbow = new THREE.Group();
  elbow.position.y = -0.55;
  shoulder.add(elbow);
  const joint = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), sleeve);
  elbow.add(joint);
  const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, 0.46, 12), skin);
  fore.position.y = -0.24;
  elbow.add(fore);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 12), sleeve);
  cuff.position.y = -0.06;
  elbow.add(cuff);
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), skin);
  hand.position.y = -0.53; hand.scale.set(0.9, 1.1, 0.75);
  elbow.add(hand);
  const finger = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.16, 8), skin);
  finger.position.y = -0.68;
  elbow.add(finger);
  return { shoulder, elbow };
}

function buildRig(config: AvatarConfig): Rig {
  const skin = new THREE.MeshLambertMaterial({ color: safeColour(config.skin, DEFAULT_SKIN) });
  const accentColour = safeColour(config.accent, DEFAULT_ACCENT);
  const accent = new THREE.MeshLambertMaterial({ color: accentColour });
  const accentDark = new THREE.MeshLambertMaterial({ color: accentColour.clone().multiplyScalar(0.72) });
  const hair = new THREE.MeshLambertMaterial({ color: HAIR });
  const white = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const dark = new THREE.MeshBasicMaterial({ color: '#24160f' });
  const mouthMat = new THREE.MeshBasicMaterial({ color: '#7c2d2d' });
  const blush = new THREE.MeshBasicMaterial({ color: '#e8756a', transparent: true, opacity: 0.28 });

  const root = new THREE.Group();

  // kurta / blazer-like body
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.64, 1.35, 20, 1), accent);
  torso.position.y = 0.33; torso.scale.z = 0.6;
  root.add(torso);
  const yoke = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), accent);
  yoke.position.y = 0.86; yoke.scale.set(1.12, 0.42, 0.62);
  root.add(yoke);
  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.7, 0.02), accentDark);
  placket.position.set(0, 0.6, 0.29); placket.rotation.x = -0.09;
  root.add(placket);
  for (let i = 0; i < 3; i++) {
    const button = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), white);
    button.position.set(0, 0.84 - i * 0.17, 0.3 + i * 0.012);
    root.add(button);
  }
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.05, 8, 20), accentDark);
  collar.position.y = 1.03; collar.rotation.x = Math.PI / 2; collar.scale.set(1, 0.85, 1);
  root.add(collar);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.32, 14), skin);
  neck.position.y = 1.14;
  root.add(neck);

  // head (pivot at the neck so nods look natural)
  const headPivot = new THREE.Group();
  headPivot.position.y = 1.22;
  root.add(headPivot);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 28, 20), skin);
  head.position.y = 0.42; head.scale.set(0.95, 1.08, 0.95);
  headPivot.add(head);
  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.485, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), hair);
  hairCap.position.set(0, 0.45, -0.03); hairCap.rotation.x = -0.6; hairCap.scale.set(0.98, 1.08, 1);
  headPivot.add(hairCap);
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.44, 18, 12), hair);
  hairBack.position.set(0, 0.36, -0.13); hairBack.scale.set(1, 1.1, 0.85);
  headPivot.add(hairBack);
  const bun = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), hair);
  bun.position.set(0, 0.74, -0.4);
  headPivot.add(bun);
  for (const side of [1, -1] as const) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), skin);
    ear.position.set(side * 0.43, 0.4, 0.02); ear.scale.set(0.6, 1, 0.8);
    headPivot.add(ear);
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(0.075, 14), blush);
    cheek.position.set(side * 0.26, 0.27, 0.34); cheek.rotation.y = side * 0.55;
    headPivot.add(cheek);
  }
  const eyes: THREE.Group[] = []; const pupils: THREE.Mesh[] = []; const brows: THREE.Mesh[] = [];
  for (const side of [1, -1] as const) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.165, 0.47, 0.375);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.082, 14, 10), white);
    ball.scale.set(1, 1.05, 0.45);
    eye.add(ball);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 8), dark);
    pupil.position.z = 0.035; pupil.scale.z = 0.4;
    eye.add(pupil);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 4), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    glint.position.set(0.015, 0.018, 0.056);
    eye.add(glint);
    headPivot.add(eye);
    eyes.push(eye); pupils.push(pupil);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.028, 0.03), hair);
    brow.position.set(side * 0.17, 0.615, 0.378); brow.rotation.z = -side * 0.1;
    headPivot.add(brow);
    brows.push(brow);
  }
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), skin);
  nose.position.set(0, 0.36, 0.445); nose.scale.set(0.8, 1, 0.8);
  headPivot.add(nose);
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.105, 20), mouthMat);
  mouth.position.set(0, 0.2, 0.407); mouth.rotation.x = 0.36;
  headPivot.add(mouth);

  const armBoard = buildArm(1, skin, accent);   // the arm on the board side of the screen
  const armOther = buildArm(-1, skin, accent);
  root.add(armBoard.shoulder, armOther.shoulder);

  return { root, torso, headPivot, mouth, eyes, pupils, brows, armBoard, armOther, skin, accent, accentDark };
}

function FallbackFace({ mouth, gesture, config }: { mouth: number; gesture: AvatarGesture; config: AvatarConfig }) {
  const skin = /^#/.test(config.skin ?? '') ? config.skin : DEFAULT_SKIN;
  const accent = /^#/.test(config.accent ?? '') ? config.accent : DEFAULT_ACCENT;
  const open = 2 + clamp01(mouth) * 16;
  const tilt = gesture === 'think' ? -6 : gesture === 'nod' ? 3 : 0;
  return (
    <svg viewBox="0 0 200 260" width="100%" height="100%" role="img" aria-label={`${config.name || 'Teacher'} (simple view)`} preserveAspectRatio="xMidYMax meet">
      <path d="M20 260 Q22 190 100 182 Q178 190 180 260 Z" fill={accent} />
      {gesture === 'point' && <path d="M170 215 L198 170" stroke={accent} strokeWidth="18" strokeLinecap="round" />}
      <rect x="86" y="150" width="28" height="40" rx="10" fill={skin} />
      <g transform={`rotate(${tilt} 100 150)`}>
        <ellipse cx="100" cy="74" rx="62" ry="60" fill={HAIR} />
        <ellipse cx="100" cy="100" rx="56" ry="62" fill={skin} />
        <path d="M44 88 Q60 40 100 42 Q140 40 156 88 Q130 60 100 62 Q70 60 44 88 Z" fill={HAIR} />
        <ellipse cx="78" cy="98" rx="9" ry="10" fill="#fff" /><ellipse cx="122" cy="98" rx="9" ry="10" fill="#fff" />
        <circle cx="79" cy={gesture === 'think' ? 95 : 99} r="5" fill="#24160f" /><circle cx="123" cy={gesture === 'think' ? 95 : 99} r="5" fill="#24160f" />
        <path d="M66 82 Q78 76 90 82 M110 82 Q122 76 134 82" stroke={HAIR} strokeWidth="4" fill="none" strokeLinecap="round" />
        <ellipse cx="100" cy="132" rx={15 - clamp01(mouth) * 3} ry={open / 2 + 1} fill="#7c2d2d" style={{ transition: 'ry 70ms linear, rx 70ms linear' }} />
        <ellipse cx="66" cy="120" rx="9" ry="6" fill="#e8756a" opacity=".3" /><ellipse cx="134" cy="120" rx="9" ry="6" fill="#e8756a" opacity=".3" />
      </g>
    </svg>
  );
}

export function Avatar(props: AvatarProps) {
  const { mouth, gesture, speaking, config, className, style } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const live = useRef({ mouth: 0, gesture: 'idle' as AvatarGesture, speaking: false });
  live.current = { mouth: clamp01(mouth), gesture, speaking };
  const rigRef = useRef<Rig | null>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || fallback) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      setFallback(true);
      return;
    }
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    const canvas = renderer.domElement;
    canvas.style.width = '100%'; canvas.style.height = '100%'; canvas.style.display = 'block';
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f9c, 1.9));
    const key = new THREE.DirectionalLight(0xfff2e0, 1.5);
    key.position.set(1.5, 3, 4);
    scene.add(key);
    const rig = buildRig(config);
    rigRef.current = rig;
    scene.add(rig.root);

    const resize = () => {
      const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // keep head and shoulders in view whatever the panel's shape
      const halfH = 1.12, halfW = 0.98, t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const dist = Math.max(halfH / t, halfW / (t * camera.aspect));
      camera.position.set(0, 1.12, dist + 0.15);
      camera.lookAt(0, 1.08, 0);
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(host);

    // animation state
    let raf = 0, last = performance.now(), t = 0;
    let mouthNow = 0, quietFor = 0;
    let blink = 0, nextBlink = 2 + Math.random() * 3;
    let nodPhase = 0;
    const pose = { headX: 0, headY: 0, headZ: 0, brow: 0, look: 0, bSz: 0.14, bSx: 0, bEz: 0.08, bEx: 0, oSz: -0.14, oSx: 0, oEz: -0.08, oEx: 0 };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
      const s = live.current;

      // mouth: follow the voice; if the voice gives no mouth values, move gently while speaking
      quietFor = s.mouth > 0.02 ? 0 : quietFor + dt;
      const targetMouth = s.mouth > 0.02 ? s.mouth : s.speaking && quietFor > 0.3 ? 0.3 + 0.28 * Math.sin(t * 11) + 0.14 * Math.sin(t * 17.3) : 0;
      mouthNow = ease(mouthNow, clamp01(targetMouth), 22, dt);
      rig.mouth.scale.set(1 - 0.28 * mouthNow, 0.14 + 0.95 * mouthNow, 1);

      // blink
      nextBlink -= dt;
      if (nextBlink <= 0) { blink = 0.14; nextBlink = 2.4 + Math.random() * 3.2; }
      blink = Math.max(0, blink - dt);
      const lid = blink > 0 ? Math.max(0.08, Math.abs(blink - 0.07) / 0.07) : 1;
      rig.eyes.forEach((e) => { e.scale.y = lid; });

      // gesture targets
      const g = s.gesture;
      let tHeadX = 0, tHeadY = 0, tHeadZ = 0, tBrow = 0, tLook = 0;
      let bSz = 0.14, bSx = 0, bEz = 0.08, bEx = -0.12;      // board-side arm: resting
      let oSz = -0.14, oSx = 0, oEz = -0.08, oEx = -0.12;    // other arm: resting
      if (g === 'point') { bSz = 1.72; bSx = -0.18; bEz = 0.12; bEx = 0; tHeadY = 0.36; tHeadX = 0.03; }
      else if (g === 'think') { oSx = -0.85; oSz = 0.35; oEx = -2.0; oEz = 0.6; tHeadZ = 0.15; tHeadX = -0.1; tHeadY = -0.12; tBrow = 1; tLook = 1; }
      if (g === 'nod') { nodPhase += dt * 7; tHeadX += 0.16 * Math.max(0, Math.sin(nodPhase)); } else nodPhase = 0;
      if (s.speaking) { tHeadX += 0.025 * Math.sin(t * 4.6); tHeadY += 0.05 * Math.sin(t * 1.3); tHeadZ += 0.015 * Math.sin(t * 2.1); }
      else tHeadY += 0.03 * Math.sin(t * 0.5);

      const k = 7;
      pose.headX = ease(pose.headX, tHeadX, g === 'nod' ? 16 : k, dt); pose.headY = ease(pose.headY, tHeadY, k, dt); pose.headZ = ease(pose.headZ, tHeadZ, k, dt);
      pose.brow = ease(pose.brow, tBrow, k, dt); pose.look = ease(pose.look, tLook, k, dt);
      pose.bSz = ease(pose.bSz, bSz, k, dt); pose.bSx = ease(pose.bSx, bSx, k, dt); pose.bEz = ease(pose.bEz, bEz, k, dt); pose.bEx = ease(pose.bEx, bEx, k, dt);
      pose.oSz = ease(pose.oSz, oSz, k, dt); pose.oSx = ease(pose.oSx, oSx, k, dt); pose.oEz = ease(pose.oEz, oEz, k, dt); pose.oEx = ease(pose.oEx, oEx, k, dt);

      rig.headPivot.rotation.set(pose.headX, pose.headY, pose.headZ);
      rig.brows.forEach((b) => { b.position.y = 0.615 + 0.03 * pose.brow; });
      rig.pupils.forEach((p) => { p.position.y = 0.02 * pose.look; p.position.x = 0.018 * Math.sin(pose.headY * 2); });
      const sway = 0.012 * Math.sin(t * 0.7);
      rig.armBoard.shoulder.rotation.set(pose.bSx, 0, pose.bSz + (g === 'point' ? 0.03 * Math.sin(t * 3) : sway));
      rig.armBoard.elbow.rotation.set(pose.bEx, 0, pose.bEz);
      rig.armOther.shoulder.rotation.set(pose.oSx, 0, pose.oSz - sway);
      rig.armOther.elbow.rotation.set(pose.oEx, 0, pose.oEz);

      // breathing and a slight sway
      const breath = Math.sin(t * 1.6);
      rig.torso.scale.set(1 + 0.008 * breath, 1 + 0.012 * breath, 0.6 + 0.01 * breath);
      rig.headPivot.position.y = 1.22 + 0.008 * breath;
      rig.root.rotation.z = sway;
      rig.root.rotation.y = 0.04 * Math.sin(t * 0.4);

      renderer.render(scene, camera);
    };
    const start = () => { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
    const onVisibility = () => { if (document.hidden) stop(); else start(); };
    document.addEventListener('visibilitychange', onVisibility);
    const onLost = (e: Event) => { e.preventDefault(); stop(); setFallback(true); };
    canvas.addEventListener('webglcontextlost', onLost);
    start();

    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      ro?.disconnect();
      const materials = new Set<THREE.Material>();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => materials.add(x)); }
      });
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      try { renderer.forceContextLoss(); } catch { /* already gone */ }
      canvas.remove();
      rigRef.current = null;
    };
    // the scene is built once; colours are updated below without rebuilding
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallback]);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    rig.skin.color.copy(safeColour(config.skin, DEFAULT_SKIN));
    const accent = safeColour(config.accent, DEFAULT_ACCENT);
    rig.accent.color.copy(accent);
    rig.accentDark.color.copy(accent.clone().multiplyScalar(0.72));
  }, [config.skin, config.accent, fallback]);

  return (
    <div ref={hostRef} className={className} role="img" aria-label={fallback ? undefined : `${config.name || 'Teacher'}, the AI teacher`}
      style={{ width: '100%', height: '100%', minHeight: 80, position: 'relative', overflow: 'hidden', ...style }}>
      {fallback && <FallbackFace mouth={mouth} gesture={gesture} config={config} />}
    </div>
  );
}
export default Avatar;
