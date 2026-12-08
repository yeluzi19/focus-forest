import type {CSSProperties} from 'react';

type Light = 'night' | 'dawn' | 'morning' | 'day' | 'afternoon' | 'twilight';
type SolarReading = {timezone?: string; sunrise: (number | null)[]; sunset: (number | null)[]};
type SkyPalette = [center: string, edge: string, glow: string];

const palettes: Record<Light, SkyPalette> = {
  night: ['#233c59', '#101d39', '#7faed6'],
  dawn: ['#f8d2e3', '#7c8fc1', '#ffb3a1'],
  morning: ['#fff3cf', '#8dc0a8', '#fff0a0'],
  day: ['#effaff', '#7fbad9', '#ffffdc'],
  afternoon: ['#ffedbd', '#cca777', '#ffd77b'],
  twilight: ['#ffcaa8', '#9a658d', '#ff9362'],
};
const labels: Record<Light, string> = {
  night: '夜晚', dawn: '黎明', morning: '清晨', day: '日间', afternoon: '午后', twilight: '黄昏',
};
const clamp = (value: number) => Math.min(1, Math.max(0, value));

function localClock(timestamp: number, timezone?: string) {
  const date = new Date(timestamp);
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(date);
      const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
      return {
        minute: Number(value('hour')) * 60 + Number(value('minute')),
        dateKey: [value('year'), value('month'), value('day')].join('-'),
      };
    } catch { /* Use the device clock if the zone is unavailable. */ }
  }
  return {
    minute: date.getHours() * 60 + date.getMinutes(),
    dateKey: [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-'),
  };
}

export function solarClock(now: number, reading?: SolarReading | null) {
  const {minute, dateKey} = localClock(now, reading?.timezone);
  for (const [index, rise] of (reading?.sunrise ?? []).entries()) {
    const set = reading?.sunset?.[index];
    if (typeof rise !== 'number' || !Number.isFinite(rise) ||
        typeof set !== 'number' || !Number.isFinite(set)) continue;
    const morning = localClock(rise * 1000, reading?.timezone);
    const evening = localClock(set * 1000, reading?.timezone);
    if (morning.dateKey === dateKey && evening.minute > morning.minute) {
      return {minute, sunrise: morning.minute, sunset: evening.minute};
    }
  }
  return {minute, sunrise: 360, sunset: 1080};
}

export function formatMinute(minute: number) {
  return [Math.floor(minute / 60), minute % 60].map((value) => String(value).padStart(2, '0')).join(':');
}

export function daylightAt(minute: number, sunrise: number, sunset: number) {
  const day = sunset - sunrise;
  const margin = Math.min(54, day * .16);
  const stops: [number, Light][] = [
    [sunrise - margin, 'night'],
    [sunrise - margin * .22, 'dawn'],
    [sunrise + margin, 'morning'],
    [sunrise + day * .43, 'day'],
    [sunrise + day * .75, 'afternoon'],
    [sunset + margin * .12, 'twilight'],
    [sunset + margin, 'night'],
  ];
  const upper = stops.findIndex(([at]) => minute < at);
  const [start, from] = stops[Math.max(0, (upper < 0 ? stops.length : upper) - 1)];
  const [end, to] = stops[upper < 0 ? stops.length - 1 : upper];
  const t = start === end ? 0 : clamp((minute - start) / (end - start));
  const light = t < .5 ? from : to;
  const blend = (i: number) => `color-mix(in oklab, ${palettes[from][i]} ${(100 * (1 - t)).toFixed(1)}%, ${palettes[to][i]})`;
  const sun = clamp((minute - sunrise) / day);
  const afterSunset = (minute - sunset + 1440) % 1440;
  const moon = clamp(afterSunset / (1440 - day));
  const sunOpacity = clamp((minute - sunrise + margin * .65) / margin) *
    clamp((sunset + margin * .55 - minute) / margin);
  const darkness = Math.max(
    clamp((sunrise + margin * .15 - minute) / margin),
    clamp((minute - sunset + margin * .15) / margin),
  );

  return {
    light,
    label: labels[light],
    style: {
      '--daylight-center': blend(0),
      '--daylight-edge': blend(1),
      '--daylight-glow': blend(2),
      '--daylight-weight': `${Math.round(59 + darkness * 23)}%`,
      '--sun-x': `${(13 + sun * 74).toFixed(2)}%`,
      '--sun-y': `${(48 - Math.sin(Math.PI * sun) * 39).toFixed(2)}%`,
      '--sun-visibility': sunOpacity.toFixed(3),
      '--moon-x': `${(15 + moon * 70).toFixed(2)}%`,
      '--moon-y': `${(44 - Math.sin(Math.PI * moon) * 40).toFixed(2)}%`,
      '--night-visibility': darkness.toFixed(3),
    } as CSSProperties,
  };
}
