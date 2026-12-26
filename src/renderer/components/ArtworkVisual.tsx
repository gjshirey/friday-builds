import { memo, useId, useMemo, useState } from 'react';
import { BUILTIN_ARTWORK_KEYS as art } from '@shared/constants/fixtures';

const scenes = {
  [art.JAM_BANNER_SIGNAL]: 'signal',
  [art.JAM_BANNER_CLOCKWORK]: 'clock',
  [art.GAME_SIGNAL_DRIFT]: 'drift',
  [art.GAME_EMBER_COURIER]: 'ember',
  [art.GAME_RUST_ORBIT]: 'orbit',
  [art.GAME_GLASS_HARBOR]: 'harbor',
} as const;

type Scene = typeof scenes[keyof typeof scenes];
type Palette = [sky: string, haze: string, light: string, far: string, near: string];
const palettes: Record<Scene, Palette> = {
  signal: ['#100e15', '#9b4d36', '#ffb577', '#4a292e', '#130f18'],
  clock: ['#13111c', '#6a5262', '#ecb489', '#382a41', '#17121e'],
  drift: ['#101e2c', '#43898c', '#b3ebcd', '#294b58', '#101c29'],
  ember: ['#25141b', '#c15136', '#ffbc64', '#54272b', '#24141d'],
  orbit: ['#100f1a', '#794d5c', '#e9a77b', '#3a2738', '#16111e'],
  harbor: ['#111b32', '#4d689c', '#cad5fb', '#313858', '#10192a'],
};

function hash(value: string) {
  return [...value].reduce((result, letter) => Math.imul(result ^ letter.charCodeAt(0), 16777619), 2166136261) >>> 0;
}

interface ArtworkProps {
  source?: string;
  seed: string;
  alt?: string;
  className?: string;
  detail?: 'hero' | 'card';
}

export const ArtworkVisual = memo(function ArtworkVisual({ source, seed, alt = '', className = '', detail = 'card' }: ArtworkProps) {
  const [failedSource, setFailedSource] = useState<string>();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const isHero = detail === 'hero';
  const builtin = source && Object.prototype.hasOwnProperty.call(scenes, source)
    ? scenes[source as keyof typeof scenes] : null;
  const lights = useMemo(() => {
    const count = isHero ? 60 : 24;
    return Array.from({ length: count }, (_, index) => {
      const point = hash(seed + '-sky-' + index);
      return { x: point % 900, y: (point >>> 12) % 235, r: ((point >>> 5) % 12 + 2) / 10, opacity: ((point >>> 21) % 36 + 8) / 100 };
    });
  }, [seed, isHero]);
  if (source && /^(https:\/\/|data:image\/(?:jpeg|png|webp);base64,)/i.test(source) && source !== failedSource) {
    return <img className={'artwork ' + className} src={source} alt={alt} referrerPolicy="no-referrer" decoding="async" loading={isHero ? 'eager' : 'lazy'} onError={() => setFailedSource(source)} />;
  }

  const seedHash = hash(seed);
  const scene = builtin ?? (['signal', 'clock', 'drift', 'ember', 'orbit', 'harbor'] as const)[seedHash % 6];
  const [sky, haze, light, far, near] = builtin ? palettes[scene] : [
    'hsl(' + (seedHash % 360) + ' 29% 12%)',
    'hsl(' + (seedHash % 360) + ' 42% 38%)',
    'hsl(' + ((seedHash % 360 + 36) % 360) + ' 72% 72%)',
    'hsl(' + (seedHash % 360) + ' 28% 26%)',
    'hsl(' + (seedHash % 360) + ' 30% 10%)',
  ];
  const paint = (key: string) => 'url(#' + id + '-' + key + ')';
  const orbit = scene === 'orbit' || scene === 'clock';
  const signal = scene === 'signal';
  const ember = scene === 'ember';
  const harbor = scene === 'harbor';
  const center = builtin ? (signal ? 684 : 610) : 440 + seedHash % 250;
  const radius = builtin ? (signal ? 106 : 78) : 64 + seedHash % 54;
  const horizon = signal ? 290 : 264;

  return (
    <svg className={'artwork ' + className} viewBox="0 0 900 440" preserveAspectRatio="xMidYMid slice" role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
      <defs>
        <linearGradient id={id + '-sky'} x2="0" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor={sky} /><stop offset=".48" stopColor={sky} /><stop offset="1" stopColor={haze} />
        </linearGradient>
        <radialGradient id={id + '-halo'}>
          <stop stopColor={light} stopOpacity=".65" /><stop offset=".48" stopColor={haze} stopOpacity=".52" /><stop offset="1" stopColor={haze} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id + '-disc'} x2="0" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor={light} /><stop offset="1" stopColor={haze} />
        </linearGradient>
        <linearGradient id={id + '-ground'} x2=".35" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor={far} /><stop offset="1" stopColor={near} />
        </linearGradient>
        <linearGradient id={id + '-edge'} x2="0" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor={near} stopOpacity="0" /><stop offset="1" stopColor={near} stopOpacity=".9" />
        </linearGradient>
        <radialGradient id={id + '-vignette'}>
          <stop offset=".32" stopColor="#06070d" stopOpacity="0" /><stop offset="1" stopColor="#06070d" stopOpacity=".55" />
        </radialGradient>
        <pattern id={id + '-scan'} width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 0H4" stroke="#02030a" opacity=".27" />
        </pattern>
        {isHero && <filter id={id + '-grain'} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".68" numOctaves="2" seed={seedHash % 31 + 1} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>}
        <clipPath id={id + '-moon'}><circle cx={center} cy="174" r={radius} /></clipPath>
      </defs>

      <path fill={paint('sky')} d="M0 0h900v440H0Z" />
      <ellipse cx={center} cy="187" rx={signal ? 390 : 299} ry="236" fill={paint('halo')} />
      {lights.map(({ x, y, r, opacity }, index) => <circle key={index} cx={x} cy={y} r={r} fill={light} opacity={opacity} />)}
      <g fill="none" stroke={light} opacity=".09">
        <path d="M0 159 94 149 258 152 352 143 520 151 750 119 900 120M0 187l126-8 170 4 149-12 180-11 144-1 131-9M0 222l147-6 150 8 175-24 183 10 245-16" />
        <path d="M94 126h144m-193 96h160m568-101h75m-94 96h144" />
      </g>
      <circle cx={center} cy="174" r={radius + 11} fill="none" stroke={light} opacity=".18" />
      <circle cx={center} cy="174" r={radius} fill={paint('disc')} opacity={orbit ? '.55' : '.92'} />
      <g clipPath={paint('moon')} opacity=".28">
        {Array.from({ length: 8 }, (_, index) => <path key={index} d={'M' + (center - radius) + ' ' + (132 + index * 17) + 'h' + (radius * 2)} stroke={index % 3 === 0 ? light : haze} strokeWidth={index % 3 === 0 ? 1 : 4 + index} />)}
        <path d="M420 240q150-67 350-66M477 264q143-56 291-56" stroke={sky} fill="none" strokeWidth="8" />
      </g>

      {orbit ? <OrbitalScene scene={scene} light={light} far={far} near={near} /> : <>
        <path d={'M0 ' + horizon + ' 70 261 124 264 171 230 207 246 231 224 267 233 306 271 346 267 408 239 451 256 483 256 541 229 566 240 626 224 670 252 727 260 782 221 816 212 857 235 900 225V440H0Z'} fill={haze} opacity=".57" />
        <path d="M0 314 52 299 130 301 179 281 220 283 256 266 306 294 361 288 409 300 488 273 509 280 522 274 561 289 613 269 658 280 691 265 742 287 791 273 833 280 900 254V440H0Z" fill={far} />
        <path d="M0 375 76 350 154 351 214 326 283 339 343 321 396 320 455 309 518 326 579 322 645 309 725 330 791 302 849 300 900 286V440H0Z" fill={paint('ground')} />
        <g fill="none" stroke={light} opacity=".18">
          <path d="m0 376 105-16 49 1 65-23 64 11 61-17 58-3 72-12 50 15 44 1 79-16 81 20 73-25 99-16" />
          <path d="m230 370 126-23 111-8 82 15 98-22 102 14 151-17M25 391l151-20 68 10 110-23 117-5 89 19 70-19 116 7 154-12" />
        </g>
        {signal && <SignalScene light={light} near={near} />}
        {scene === 'drift' && <DriftScene light={light} near={near} />}
        {ember && <EmberScene light={light} near={near} />}
        {harbor && <HarborScene light={light} near={near} />}
        <path d="M0 424l96-24 82 5 63-15 81 8 85-18 44 9 81-15 75 18 100-18 50 12 62-14 81 2v66H0Z" fill={near} opacity=".8" />
      </>}
      <path d="M0 300h900v140H0Z" fill={paint('edge')} opacity=".6" />
      <path d="M0 0h900v440H0Z" fill={paint('scan')} opacity=".22" />
      <path d="M0 0h900v440H0Z" fill={paint('vignette')} />
      {isHero && <path d="M0 0h900v440H0Z" filter={paint('grain')} opacity=".13" style={{ mixBlendMode: 'soft-light' }} />}
    </svg>
  );
});

function SignalScene({ light, near }: { light: string; near: string }) {
  return <g>
    <path d="M534 366h70l19-13h135l42 12h74l26 11h-373Z" fill={near} />
    <g stroke={near} fill="none" strokeWidth="2.5">
      <path d="m632 353 13-144 12 144m-21-20 17 2-15-15 13-1-12-12 11-1-9-12 8-2-7-11 6-2m-3-94v24m-15 23h30m-39 13h48m-39-13-3 7m34-7 3 7M738 353l14-223 14 223m-24-22h20l-19-23 17 1-16-22 15 1-13-24 11 2-10-21 9 1-8-23 6 2-5-21 4 3m-35-24h69m-54-15h39m-33 30h26m-13-69v-28m-32 87 5 11m61-11-5 11m-43 176h29" />
      <path d="M635 260q49 31 111-43m14 9q47 52 110 42" strokeWidth="1.2" opacity=".7" />
      <path d="M850 360l10-145 9 145m-18-81h20m-15-35h9m-5-49v20" />
    </g>
    <g fill={near}>
      <path d="M710 354h93v-13h-20l-8-13h-39l-9 13h-17Z" />
      <path d="M608 353h35l-5-14h-23Zm191 1h46v-13l-11-5h-23l-12 7Z" />
    </g>
    <g fill={light}><circle cx="752" cy="102" r="2.3" /><circle cx="645" cy="186" r="1.6" /><circle cx="860" cy="196" r="1.5" /><path d="M738 342h3v2h-3zm8 0h3v2h-3zm8 0h3v2h-3zm8 0h3v2h-3zm8 0h3v2h-3z" /></g>
    <g fill="none" stroke={light} opacity=".34" strokeWidth="1"><path d="M739 96q13-13 26 0m-35-5q22-23 44 0m-52-6q30-32 60 0" /></g>
  </g>;
}

function DriftScene({ light, near }: { light: string; near: string }) {
  return <g>
    <path d="m90 355 194-42 174-14 108 5-130 14-149 19-107 27-146 21Z" fill={light} opacity=".17" />
    <path d="m172 354 222-49 119-5" fill="none" stroke={light} opacity=".72" strokeWidth="2" />
    <path d="m405 299 104-12 52-28 18 3-18 23 83 2 50 13-62 4-70 15-41-8-79 1Z" fill={near} stroke={light} strokeOpacity=".63" />
    <path d="m496 298 66-14 54 3 19 4-83 4-30 10Z" fill={light} opacity=".76" />
    <path d="m581 299 81-4-45 10-53 7Z" fill="#263943" />
    <path d="M35 196h179m-120 8h236m302 23h222m-98-10h98" fill="none" stroke={light} opacity=".25" />
  </g>;
}

function EmberScene({ light, near }: { light: string; near: string }) {
  return <g>
    <path d="m0 344 82 5 73-24 67-1 37-18 47 16 56-13 49 6-96 22-42 29-134 27L0 401Z" fill={near} />
    <path d="m342 319 55 10 79-10 52 8-62 9-82 2-66 27-46-1-41 32 63-21 35-3 67-24 79-3 91-21-90-9-79 8Z" fill={light} opacity=".75" />
    <path d="m658 322 31-46 30 1 15 15 18 5 32 35-83 22-74-8Z" fill={near} />
    <circle cx="699" cy="235" r="15" fill={near} stroke={light} strokeOpacity=".65" />
    <path d="m680 251 21 0 19 20 28 4 17 15-11 4-33-8-15-8-11 17-24-5 5-24Z" fill={near} stroke={light} strokeOpacity=".5" />
    <path d="m693 233 19-3-3 8-15 3Z" fill={light} />
    <path d="m637 294 42 6 27 26-26 10-81 2 25-13-19-11Z" fill={near} stroke={light} strokeOpacity=".4" />
    <path d="m654 311 29 12-60 8 19-9Z" fill={light} />
    <path d="M566 284l-91 35 106-27m22 21-79 25 99-18m-68 24-57 13" fill="none" stroke={light} opacity=".55" />
  </g>;
}

function HarborScene({ light, near }: { light: string; near: string }) {
  return <g>
    <path d="m587 207-198 19 197-8 218 24Z" fill={light} opacity=".23" />
    <path d="m573 317 11-112h18l12 112zm3-111h35l-6-13h-22zm3-18 15-12 14 12Z" fill={near} stroke={light} strokeOpacity=".53" />
    <path d="M583 188h21v8h-21z" fill={light} />
    <path d="m480 330 31-14 36 2 25-12 37 1 35 29 55 9-69 24h-89l-66-13Z" fill={near} />
    <path d="M394 355h61m-78 11h112m134 9h163m-392 13h381m-270 21h146m34-52h72" stroke={light} opacity=".22" />
  </g>;
}

function OrbitalScene({ scene, light, far, near }: { scene: Scene; light: string; far: string; near: string }) {
  if (scene === 'clock') return <g transform="translate(650 224) rotate(-15)">
    {[152, 128, 91, 61, 37].map((r, index) => <circle key={r} r={r} fill={index % 2 ? far : 'none'} fillOpacity=".4" stroke={light} strokeOpacity={index % 2 ? '.8' : '.33'} strokeWidth={index === 1 ? 5 : 2} />)}
    {Array.from({ length: 24 }, (_, index) => <path key={index} transform={'rotate(' + index * 15 + ')'} d={index % 3 ? 'M0-123v13' : 'M0-135v31'} stroke={light} strokeWidth={index % 3 ? 2 : 4} opacity=".63" />)}
    <path d="M0 0 39-59 12 4-5 16ZM0 0l-72-10 67-4 17 11Z" fill={light} />
    <circle r="12" fill={near} stroke={light} strokeWidth="2" />
    <path d="m-292 97 120-1 53-31M138-66l71-38h116m-493 241 56-24m229-230 73-30" fill="none" stroke={light} opacity=".34" />
  </g>;
  return <g transform="translate(561 224) rotate(-19)">
    <ellipse rx="241" ry="78" fill="none" stroke={light} strokeOpacity=".35" strokeWidth="2" />
    <ellipse rx="229" ry="66" fill="none" stroke={light} strokeOpacity=".17" />
    <path d="M-256 38h493v12h-493zm46-60h117v66h-117zm283-8h137v71H73z" fill={near} stroke={light} strokeOpacity=".64" />
    <path d="M-209-10h117m-117 14h117m-117 14h117m-89-41v62m29-62v62m29-62v62M74-15h136M74-1h136M74 13h136m-103-43v69m34-69v69m34-69v69" stroke={light} opacity=".36" />
    <path d="m-91 27 43-64h80L77 6v53L18 84h-62l-46-43Z" fill={far} stroke={light} strokeWidth="2" />
    <path d="m-48-37 16 54 76-1L32-37M-32 17l-12 67m88-68-26 68m26-68 33-10" fill="none" stroke={light} opacity=".66" />
    <path d="M-18-37v-52m-26 0H9m18 174v19m-24-2h67" stroke={light} opacity=".6" />
    <path d="M-44 33h11v6h-11zm18 0h11v6h-11zm17 0H2v6H-9zm18 0h11v6H9z" fill={light} />
  </g>;
}
