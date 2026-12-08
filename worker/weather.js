const weatherCache = new Map();

function coordinates(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) &&
    Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

export async function weatherRequest(url, headers) {
  const citySearch = url.pathname.endsWith("/cities");
  let upstream;
  if (citySearch) {
    const name = url.searchParams.get("q")?.trim();
    if (!name || name.length < 2 || name.length > 60)
      return Response.json({ error: "请输入 2 到 60 个字符的城市名。" }, { status: 400, headers });
    upstream = new URL("https://geocoding-api.open-meteo.com/v1/search");
    upstream.search = new URLSearchParams({ name, language: "zh", count: "8" });
  } else {
    const lat = url.searchParams.get("lat"), lon = url.searchParams.get("lon");
    if (!lat?.trim() || !lon?.trim() || !coordinates(Number(lat), Number(lon)))
      return Response.json({ error: "天气查询位置无效。" }, { status: 400, headers });
    upstream = new URL("https://api.open-meteo.com/v1/forecast");
    upstream.search = new URLSearchParams({
      latitude: Number(lat).toFixed(1),
      longitude: Number(lon).toFixed(1),
      current: "temperature_2m,weather_code,is_day,wind_speed_10m",
      daily: "sunrise,sunset",
      forecast_days: "2",
      timezone: "auto",
      timeformat: "unixtime",
    });
  }

  const key = upstream.href;
  const cached = weatherCache.get(key);
  if (cached?.expires > Date.now())
    return Response.json(cached.data, { status: cached.status, headers });

  let data, status = 200;
  try {
    const response = await fetch(upstream, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Weather provider unavailable");
    const payload = await response.json();
    data = citySearch ? formatCities(payload) : formatWeather(payload);
  } catch {
    data = { error: "天气暂时无法更新。" };
    status = 503;
  }
  const ttl = status === 503 ? 60_000 : citySearch ? 3_600_000 : 900_000;
  if (weatherCache.size >= 128) weatherCache.delete(weatherCache.keys().next().value);
  weatherCache.set(key, { data, status, expires: Date.now() + ttl });
  return Response.json(data, { status, headers });
}

function formatCities({ results = [] }) {
  return {
    cities: results
      .filter(({ name, latitude, longitude }) => name && coordinates(latitude, longitude))
      .map(({ name, admin1, country, latitude, longitude }) => ({
        name, region: [admin1, country].filter((item) => item && item !== name).join(" · "),
        lat: Number(latitude.toFixed(1)), lon: Number(longitude.toFixed(1)),
      })),
  };
}

function formatWeather({ current, daily, timezone }) {
  if (!Number.isInteger(current?.weather_code) || !Number.isFinite(current?.time))
    throw new Error("Incomplete weather data");
  return {
    code: current.weather_code,
    temperature: current.temperature_2m,
    wind: current.wind_speed_10m,
    day: current.is_day === 1,
    observedAt: current.time * 1000,
    timezone: typeof timezone === "string" ? timezone : undefined,
    sunrise: daily?.sunrise ?? [],
    sunset: daily?.sunset ?? [],
  };
}
