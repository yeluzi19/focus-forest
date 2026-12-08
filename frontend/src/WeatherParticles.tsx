import {useEffect, useRef} from 'react';

export type WeatherKind = 'neutral' | 'clear' | 'cloudy' | 'overcast' | 'rain' | 'downpour' | 'storm' | 'snow' | 'fog';
export type WeatherMotion = 'full' | 'light' | 'off';
type ParticleMode = 'rain' | 'snow' | 'pollen';
type Particle = {x: number; y: number; phase: number};

const depths = [
  {scale: .52, speed: .6, alpha: .37, portion: .46},
  {scale: .87, speed: 1, alpha: .64, portion: .36},
  {scale: 1.49, speed: 1.42, alpha: .88, portion: .18},
];

function snowTexture(detail: boolean) {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 36;
  const ctx = sprite.getContext('2d')!;
  if (detail) {
    ctx.translate(18, 18);
    ctx.strokeStyle = '#f8fdff';
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    for (let arm = 0; arm < 6; arm++) {
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -13);
      ctx.moveTo(-3.8, -10);
      ctx.lineTo(0, -6);
      ctx.lineTo(3.8, -10);
      ctx.rotate(Math.PI / 3);
    }
    ctx.stroke();
  } else {
    const glow = ctx.createRadialGradient(18, 18, 0, 18, 18, 18);
    glow.addColorStop(0, '#fff');
    glow.addColorStop(.38, '#f5fbffdd');
    glow.addColorStop(1, '#e1f2ff00');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 36, 36);
  }
  return sprite;
}

export function WeatherParticles({kind, motion, wind, scene = false}: {
  kind: WeatherKind; motion: WeatherMotion; wind: number; scene?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heavy = kind === 'downpour' || kind === 'storm';
  const mode: ParticleMode | null = kind === 'rain' || heavy ? 'rain'
    : kind === 'snow' ? 'snow' : kind === 'clear' ? 'pollen' : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !mode || motion === 'off') return;
    const context = ctx;
    const light = motion === 'light';
    const drift = Math.max(0, Math.min(145, 27 + wind * 3.1 + (heavy ? 24 : 0)));
    const snow = mode === 'snow' ? [snowTexture(false), snowTexture(true)] : [];
    const ringCount = scene && mode === 'rain' ? (heavy ? 10 : 6) : 0;
    let rings: Particle[] = [];
    let groups: Particle[][] = [];
    let width = 0, height = 0, previous = 0, frame = 0, clock = 0;
    let visible = false;

    const makeParticle = (): Particle => ({
      x: Math.random() * width, y: Math.random() * height, phase: Math.random(),
    });

    const resize = new ResizeObserver(([entry]) => {
      ({width, height} = entry.contentRect);
      if (!width || !height) return;
      const ratio = Math.min(
        window.devicePixelRatio || 1, scene && !light ? 2 : 1.3,
        Math.sqrt(2_100_000 / (width * height)),
      );
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const coverage = Math.max(.44, Math.min(1.3, width * height / (scene ? 350_000 : 800_000)));
      const density = (mode === 'pollen' ? 28 : mode === 'snow' ? 115 : heavy ? 253 : 135)
        * coverage * (scene ? 1 : .84) * (light ? .54 : 1);
      groups = depths.map(({portion}) =>
        Array.from({length: Math.ceil(density * portion)}, makeParticle));
      rings = Array.from({length: light ? Math.ceil(ringCount / 2) : ringCount}, () => ({
        x: width * (.10 + Math.random() * .82),
        y: height * (.65 + Math.random() * .28),
        phase: Math.random(),
      }));
    });

    function draw(now: number) {
      frame = requestAnimationFrame(draw);
      const elapsed = previous ? now - previous : 0;
      if (previous && elapsed < (light || !scene ? 31 : 15)) return;
      previous = now;
      if (!width || !height) return;
      const step = Math.min(elapsed, 48) / 1000;
      clock += step;
      context.clearRect(0, 0, width, height);

      groups.forEach((group, layer) => {
        const {scale, speed, alpha} = depths[layer];
        context.globalAlpha = alpha * (scene ? 1 : .77);
        context.beginPath();
        for (const dot of group) {
          const sway = Math.sin(clock * 1.45 + dot.phase * 28);
          dot.x += (mode === 'rain' ? drift : mode === 'snow' ? drift * .28 + sway * 29 : 12 + sway * 9) * speed * step;
          dot.y += (mode === 'rain' ? (heavy ? 505 : 385) : mode === 'snow' ? 44 : -13) * speed * step;
          if (dot.x > width + 30) dot.x = -30;
          if (dot.x < -30) dot.x = width + 30;
          if (dot.y > height + 30 || dot.y < -30) {
            dot.y = mode === 'pollen' ? height + 12 : -18;
            dot.x = Math.random() * width;
          }

          if (mode === 'rain') {
            const length = (heavy ? 37 : 21) * scale * (.68 + dot.phase * .65);
            context.moveTo(dot.x - length * drift / (heavy ? 505 : 385), dot.y - length);
            context.lineTo(dot.x, dot.y);
          } else if (mode === 'snow') {
            const size = (5 + dot.phase * 7) * scale;
            context.drawImage(snow[scene && layer === 2 ? 1 : 0], dot.x - size / 2, dot.y - size / 2, size, size);
          } else {
            const radius = scale * (1.7 + sway * .45);
            context.moveTo(dot.x + radius, dot.y);
            context.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
          }
        }

        if (mode === 'rain') {
          context.strokeStyle = layer === 0 ? '#91b9cf' : '#f0fbff';
          context.lineWidth = scale * .92;
          context.lineCap = 'round';
          context.stroke();
        } else if (mode === 'pollen') {
          context.fillStyle = layer === 0 ? '#d5b267' : '#fff6c5';
          context.fill();
        }
      });

      context.lineWidth = 1;
      context.strokeStyle = '#e2f4ff';
      for (const ring of rings) {
        const life = (clock * (.52 + ring.phase * .24) + ring.phase) % 1;
        if (life > .76) continue;
        const progress = life / .76;
        context.globalAlpha = .52 * (1 - progress);
        context.beginPath();
        context.ellipse(ring.x, ring.y, 3 + progress * 24, 1 + progress * 5, 0, 0, Math.PI * 2);
        context.stroke();
        if (progress < .16) {
          context.beginPath();
          context.moveTo(ring.x - 4, ring.y - 4);
          context.lineTo(ring.x, ring.y);
          context.lineTo(ring.x + 3, ring.y - 5);
          context.stroke();
        }
      }
      context.globalAlpha = 1;
    }

    function updatePlayback() {
      if (visible && !document.hidden) {
        if (!frame) { previous = 0; frame = requestAnimationFrame(draw); }
      } else {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    }

    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      updatePlayback();
    });
    resize.observe(canvas);
    intersection.observe(canvas);
    document.addEventListener('visibilitychange', updatePlayback);
    return () => {
      resize.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', updatePlayback);
      cancelAnimationFrame(frame);
      context.clearRect(0, 0, width, height);
    };
  }, [heavy, mode, motion, scene, wind]);

  if (!mode || motion === 'off') return null;
  return <canvas ref={canvasRef} className={scene ? 'forest-weather-particles' : 'weather-sky-particles'} aria-hidden="true"/>;
}
