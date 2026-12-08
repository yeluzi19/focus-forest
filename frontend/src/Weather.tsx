import {createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {WeatherParticles, type WeatherKind as Kind, type WeatherMotion as Motion} from './WeatherParticles';
import {daylightAt, formatMinute, solarClock} from './daylight';
import './weather.css';

type Place = {name: string; region?: string; lat: number; lon: number};
type Reading = {
  code: number; temperature: number; wind: number; day: boolean;
  observedAt: number; timezone?: string; sunrise: (number | null)[]; sunset: (number | null)[];
};
type Preset = Exclude<Kind, 'neutral'> | 'night' | 'sunset' | '';
const labels: Record<Kind, string> = {
  neutral: '天气', clear: '晴', cloudy: '多云', overcast: '阴', rain: '小雨',
  downpour: '大雨', storm: '雷雨', snow: '雪', fog: '雾',
};
const presets: [Preset, string][] = [
  ['', '跟随现实'], ['clear', '晴天'], ['cloudy', '多云'], ['overcast', '阴天'],
  ['rain', '小雨'], ['downpour', '大雨'], ['storm', '雷雨'], ['snow', '下雪'],
  ['fog', '薄雾'], ['sunset', '落日'], ['night', '雨夜'],
];
const refreshEvery = 15 * 60_000;
const staleAfter = 60 * 60_000;

function readStorage<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem('tongpin-weather-' + key) || 'null'); }
  catch { return null; }
}

function saveStorage(key: string, value: unknown) {
  try { localStorage.setItem('tongpin-weather-' + key, JSON.stringify(value)); }
  catch { /* Settings still apply for this session. */ }
}

function condition(code: number): Kind {
  if (code === 0) return 'clear';
  if (code === 1 || code === 2) return 'cloudy';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 95) return 'storm';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ([63, 65, 66, 67, 81, 82].includes(code)) return 'downpour';
  if ([51, 53, 55, 56, 57, 61, 80].includes(code)) return 'rain';
  return 'neutral';
}

async function query<T>(path: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const response = await fetch(path + '?' + new URLSearchParams(params), {signal});
  if (!response.ok) throw new Error('Weather unavailable');
  return response.json();
}

const WeatherContext = createContext({
  kind: 'neutral' as Kind, light: 'day', motion: 'off' as Motion, wind: 0,
  badge: '设置天气', open: () => {},
});

export function WeatherProvider({children}: {children: ReactNode}) {
  const [place, setPlace] = useState(() => readStorage<Place>('place'));
  const placeKey = place ? `${place.lat},${place.lon}` : '';
  const [latest, setLatest] = useState(() => readStorage<{key: string; reading: Reading}>('latest'));
  const [time, setTime] = useState(Date.now);
  const [error, setError] = useState(false);
  const [preset, setPreset] = useState<Preset>('');
  const [previewMinute, setPreviewMinute] = useState<number | null>(null);
  const [motion, setMotion] = useState<Motion>(() => readStorage<Motion>('motion')
    ?? (matchMedia('(pointer: coarse)').matches ? 'light' : 'full'));
  const [reduce, setReduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const dialog = useRef<HTMLDialogElement>(null);
  const searchRequest = useRef<AbortController | null>(null);
  const locationChange = useRef(0);
  const [city, setCity] = useState('');
  const [cities, setCities] = useState<Place[]>([]);
  const [searchMessage, setSearchMessage] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');

  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduce(preference.matches);
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    let nextRequest = 0;
    let pending: AbortController | null = null;
    let stopped = false;
    async function update() {
      if (document.hidden) return;
      setTime(Date.now());
      if (!place || pending || Date.now() < nextRequest) return;
      pending = new AbortController();
      try {
        const reading = await query<Reading>('/api/weather', {
          lat: String(place.lat), lon: String(place.lon),
        }, pending.signal);
        if (stopped) return;
        const result = {key: placeKey, reading};
        setLatest(result);
        saveStorage('latest', result);
        setError(false);
        nextRequest = Date.now() + refreshEvery;
      } catch {
        if (stopped) return;
        setError(true);
        nextRequest = Date.now() + 60_000;
      } finally {
        pending = null;
      }
    }
    const reconnect = () => { nextRequest = 0; void update(); };
    const interval = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', reconnect);
    void update();
    return () => {
      stopped = true;
      pending?.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('online', reconnect);
    };
  }, [place, placeKey]);

  function choose(next: Place | null) {
    locationChange.current++;
    searchRequest.current?.abort();
    setLocating(false);
    setLocationMessage('');
    setSearchMessage('');
    setCities([]);
    setPlace(next);
    setError(false);
    setPreset('');
    setPreviewMinute(null);
    saveStorage('place', next);
    if (!next) { setLatest(null); saveStorage('latest', null); }
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    searchRequest.current?.abort();
    const request = new AbortController();
    searchRequest.current = request;
    setCities([]);
    setSearchMessage('正在搜索…');
    try {
      const result = await query<{cities: Place[]}>('/api/weather/cities', {q: city.trim()}, request.signal);
      if (request.signal.aborted) return;
      setCities(result.cities);
      setSearchMessage(result.cities.length ? '' : '没找到这个城市，可以试试英文名或拼音。');
    } catch {
      if (!request.signal.aborted) setSearchMessage('暂时无法搜索城市，请稍后重试。');
    }
  }

  function locate() {
    if (!navigator.geolocation) {
      setLocationMessage('此浏览器无法定位，请手动搜索城市。');
      return;
    }
    const generation = ++locationChange.current;
    setLocating(true);
    setLocationMessage('正在获取你的位置…');
    navigator.geolocation.getCurrentPosition(({coords}) => {
      if (generation !== locationChange.current) return;
      choose({name: '当前位置', lat: Number(coords.latitude.toFixed(1)), lon: Number(coords.longitude.toFixed(1))});
    }, () => {
      if (generation !== locationChange.current) return;
      setLocating(false);
      setLocationMessage('暂时无法取得位置，可以手动搜索城市。');
    }, {enableHighAccuracy: false, timeout: 12_000, maximumAge: 300_000});
  }

  const savedReading = latest?.key === placeKey ? latest.reading : null;
  const reading = savedReading && time - savedReading.observedAt < staleAfter ? savedReading : null;
  const realKind = reading ? condition(reading.code) : 'neutral';
  const kind = preset === 'night' ? 'rain' : preset === 'sunset' ? 'clear' : preset || realKind;
  const clock = useMemo(() => solarClock(time, savedReading), [time, savedReading]);
  const presetMinute = preset === 'night' ? 22 * 60 : preset === 'sunset' ? clock.sunset : null;
  const sceneMinute = previewMinute ?? presetMinute ?? clock.minute;
  const {light, label: lightLabel, style: daylightStyle} = daylightAt(sceneMinute, clock.sunrise, clock.sunset);
  const previewingTime = previewMinute !== null || presetMinute !== null;
  const clockLabel = formatMinute(sceneMinute);
  const liveLabel = place && reading ? `${place.name} · ${labels[realKind]}${Number.isFinite(reading.temperature) ? ` · ${Math.round(reading.temperature)}℃` : ''}` : '';
  const badge = previewMinute !== null ? `预览 · ${clockLabel}`
    : preset ? '预览 · ' + presets.find(([value]) => value === preset)?.[1]
    : liveLabel || (place ? error ? '天气暂未更新' : '正在查天气' : '设置天气');
  const detail = reading && liveLabel
    ? `${liveLabel} · ${new Date(reading.observedAt).toLocaleTimeString('zh-CN', {hour: '2-digit', minute: '2-digit'})} 更新${error ? '（暂用上次数据）' : ''}`
    : place ? error ? '天气暂未更新，稍后自动重试。' : '正在查询当地天气…'
      : '选择城市或使用当前位置，森林会随当地天气变化。';

  return <WeatherContext.Provider value={{
    kind, light, motion: reduce ? 'off' : motion, wind: preset ? 10 : reading?.wind || 0,
    badge, open: () => dialog.current?.showModal(),
  }}>
    <div className="weather-world" data-weather={kind} data-light={light} data-motion={reduce ? 'off' : motion} style={daylightStyle}>
    {children}
    <dialog ref={dialog} className="forest-weather-dialog" aria-labelledby="forest-weather-title">
      <header><h2 id="forest-weather-title">森林天气</h2><form method="dialog"><button aria-label="关闭天气设置">×</button></form></header>
      <p role="status">{detail}</p>
      <form onSubmit={search}>
        <label htmlFor="forest-weather-city">搜索城市</label>
        <div className="forest-weather-row">
          <input id="forest-weather-city" type="search" placeholder="例如 杭州" minLength={2} maxLength={60} required value={city} onChange={event => setCity(event.target.value)}/>
          <button>搜索</button>
        </div>
      </form>
      {searchMessage && <p role="status">{searchMessage}</p>}
      {cities.length > 0 && <ul aria-label="城市搜索结果">{cities.map((item, index) =>
        <li key={index}><button onClick={() => {setCity(item.name); choose(item);}}>{[item.name, item.region].filter(Boolean).join(' · ')}</button></li>)}</ul>}
      <div className="forest-weather-row">
        <button onClick={locate} disabled={locating}>使用当前位置</button>
        {place && <button onClick={() => choose(null)}>取消天气同步</button>}
      </div>
      {locationMessage && <p role="status">{locationMessage}</p>}
      <p>定位查询只发送保留一位小数的坐标。所选区域保存在本机，伙伴各自设置。</p>
      <div className="forest-weather-row">
        <label htmlFor="forest-weather-motion">动效</label>
        <select id="forest-weather-motion" value={motion} onChange={event => {
          const next = event.target.value as Motion; setMotion(next); saveStorage('motion', next);
        }}><option value="full">完整</option><option value="light">轻量</option><option value="off">关闭</option></select>
        <label htmlFor="forest-weather-preset">预览场景</label>
        <select id="forest-weather-preset" value={preset} onChange={event => {
          const next = event.target.value as Preset;
          setPreset(next);
          if (next === 'night' || next === 'sunset') setPreviewMinute(null);
        }}>
          {presets.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div className="weather-time-preview">
        <div className="weather-time-heading">
          <label htmlFor="forest-weather-time">时间预览</label>
          <output htmlFor="forest-weather-time">{clockLabel} · {lightLabel}</output>
        </div>
        <input id="forest-weather-time" type="range" min={0} max={1439} step={1}
          value={sceneMinute} aria-valuetext={`${clockLabel} ${lightLabel}`}
          onChange={event => setPreviewMinute(Number(event.target.value))}/>
        <div className="weather-time-ticks" aria-hidden="true">
          <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
        </div>
        <button type="button" disabled={!previewingTime} onClick={() => {
          setPreviewMinute(null);
          if (preset === 'night') setPreset('rain');
          if (preset === 'sunset') setPreset('clear');
        }}>{previewingTime ? '跟随当地时间' : '正在跟随当地时间'}</button>
      </div>
      <p>天气场景使用 <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> 的数据，城市来自 <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a>，许可为 <a href="https://creativecommons.org/licenses/by/4.0/deed.zh-hans" target="_blank" rel="noreferrer">CC BY 4.0</a>。</p>
    </dialog>
    </div>
  </WeatherContext.Provider>;
}

export function WeatherAtmosphere() {
  const {kind, light, motion, wind} = useContext(WeatherContext);
  return <div className="weather-atmosphere" data-weather={kind} data-light={light} data-motion={motion} aria-hidden="true">
    <span className="weather-stars"/>
    <span className="weather-celestial weather-sun"/>
    <span className="weather-celestial weather-moon"/>
    <span className="weather-cloud-bank"/>
    <span className="weather-halo"/>
    <WeatherParticles kind={kind} motion={motion} wind={wind}/>
  </div>;
}

export function WeatherBadge() {
  const {kind, light, badge, open} = useContext(WeatherContext);
  return <button type="button" className="forest-weather-badge" aria-haspopup="dialog" onClick={open}>
    <span className="weather-badge-mark" data-weather={kind} data-light={light} aria-hidden="true"/>
    <span>{badge}</span>
  </button>;
}

export function WeatherLayer() {
  const {kind, light, motion, wind} = useContext(WeatherContext);
  return <>
    <span className="forest-weather-light" data-weather={kind} data-light={light} data-motion={motion} aria-hidden="true"/>
    <WeatherParticles kind={kind} motion={motion} wind={wind} scene/>
    <WeatherBadge/>
  </>;
}
