const refreshPeriod = 15 * 60_000;
const staleLimit = 60 * 60_000;
const scenes = [...document.querySelectorAll("[data-weather-scene]")];
const badges = [...document.querySelectorAll("[data-weather-open]")];
const dialog = document.querySelector("#weather-settings");
const status = document.querySelector("#weather-status");
const cityInput = document.querySelector("#weather-city");
const cityResults = document.querySelector("#weather-cities");
const locate = document.querySelector("#weather-locate");
const clear = document.querySelector("#weather-clear");
const motion = document.querySelector("#weather-motion");
const demo = document.querySelector("#weather-demo");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const labels = {
  clear: "晴", cloudy: "多云", overcast: "阴", fog: "雾",
  rain: "小雨", downpour: "大雨", snow: "雪", storm: "雷雨",
};

function stored(key) {
  try {
    return JSON.parse(localStorage.getItem("forest-weather-" + key));
  } catch {
    return null;
  }
}

function save(key, value) {
  try {
    localStorage.setItem("forest-weather-" + key, JSON.stringify(value));
  } catch {
    // The setting still works for the current page if storage is blocked.
  }
}

let location = stored("location");
let reading = stored("reading");
let nextRefresh = 0;
let weatherRequest;
let searchRequest;
let locationChange = 0;
let unavailable = false;
let motionLevel = stored("motion") || (matchMedia("(pointer: coarse)").matches ? "light" : "full");
motion.value = motionLevel;

function condition(code) {
  if (code === 0) return "clear";
  if (code === 1 || code === 2) return "cloudy";
  if (code === 3) return "overcast";
  if (code === 45 || code === 48) return "fog";
  if (code >= 95) return "storm";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "snow";
  if ([63, 65, 66, 67, 81, 82].includes(code)) return "downpour";
  if ([51, 53, 55, 56, 57, 61, 80].includes(code)) return "rain";
  return "neutral";
}

function lightPhase(now, data) {
  const seconds = now / 1000;
  if (data) {
    for (const [index, sunrise] of data.sunrise.entries()) {
      const sunset = data.sunset[index];
      if (!Number.isFinite(sunrise) || !Number.isFinite(sunset)) continue;
      if (Math.abs(seconds - sunrise) < 1800 || Math.abs(seconds - sunset) < 2400)
        return "twilight";
      if (seconds > sunrise && seconds < sunset) return "day";
    }
    return data.sunrise.some(Number.isFinite) || !data.day ? "night" : "day";
  }
  const hour = new Date(now).getHours();
  if (hour === 6 || hour === 18) return "twilight";
  return hour >= 7 && hour < 18 ? "day" : "night";
}

function render() {
  const now = Date.now();
  const current = location && reading && now - reading.observedAt < staleLimit ? reading : null;
  const preset = demo.value;
  const kind = preset === "night" ? "rain" : preset || (current ? condition(current.code) : "neutral");
  const phase = preset === "night" ? "night" : preset ? "day" : lightPhase(now, current);
  const level = reducedMotion.matches ? "off" : motionLevel;
  const name = location?.name;
  const temperature = Number.isFinite(current?.temperature) ? ` · ${Math.round(current.temperature)}℃` : "";
  const weatherLabel = labels[kind] || "天气";
  const badgeLabel = preset
    ? `预览 · ${preset === "night" ? "雨夜" : weatherLabel}`
    : current
      ? `${name} · ${weatherLabel}${temperature}`
      : name ? "天气暂未更新" : "设置天气";
  badges.forEach((badge) => { badge.textContent = badgeLabel; });
  clear.hidden = !location;
  const message = current
    ? `${name} · ${labels[condition(current.code)] || "天气"}${temperature} · ${new Date(current.observedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 更新${unavailable ? "（暂用上次数据）" : ""}`
    : name
      ? unavailable ? `${name}的天气暂未更新，稍后自动重试。` : `正在获取${name}的天气…`
      : "选择地点后，森林会随当地天气变化。";
  if (!locate.disabled && status.textContent !== message) status.textContent = message;
  scenes.forEach((scene) => {
    scene.dataset.weather = kind;
    scene.dataset.light = phase;
    scene.dataset.motion = level;
    scene.style.setProperty("--sway-speed", `${Math.max(3.8, 7 - (current?.wind || 0) / 14)}s`);
  });
  updateAnimation(kind, level, preset ? 10 : current?.wind || 0);
}

async function api(path, params, signal) {
  const response = await fetch(path + "?" + new URLSearchParams(params), { signal });
  if (!response.ok) throw new Error("Weather unavailable");
  return response.json();
}

async function refresh() {
  if (!location || document.hidden || weatherRequest || Date.now() < nextRefresh) return;
  const request = new AbortController();
  weatherRequest = request;
  try {
    const data = await api("/api/weather", { lat: location.lat, lon: location.lon }, request.signal);
    if (request.signal.aborted) return;
    reading = data;
    save("reading", data);
    unavailable = false;
    nextRefresh = Date.now() + refreshPeriod;
  } catch {
    if (request.signal.aborted) return;
    unavailable = true;
    nextRefresh = Date.now() + 60_000;
  } finally {
    if (weatherRequest === request) {
      weatherRequest = null;
      render();
    }
  }
}

function choose(place) {
  locationChange++;
  locate.disabled = false;
  searchRequest?.abort();
  weatherRequest?.abort();
  weatherRequest = null;
  location = place;
  reading = null;
  unavailable = false;
  nextRefresh = 0;
  demo.value = "";
  cityResults.replaceChildren();
  save("location", place);
  save("reading", null);
  render();
  refresh();
}

badges.forEach((badge) => badge.addEventListener("click", () => {
  render();
  dialog.showModal();
}));
document.querySelector("#weather-city-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  searchRequest?.abort();
  const request = new AbortController();
  searchRequest = request;
  cityResults.replaceChildren(Object.assign(document.createElement("li"), { textContent: "正在搜索…" }));
  try {
    const { cities } = await api("/api/weather/cities", { q: cityInput.value.trim() }, request.signal);
    if (request.signal.aborted) return;
    cityResults.replaceChildren();
    for (const city of cities) {
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = [city.name, city.region].filter(Boolean).join(" · ");
      button.addEventListener("click", () => {
        cityInput.value = city.name;
        choose(city);
        cityInput.focus();
      });
      row.append(button);
      cityResults.append(row);
    }
    if (!cities.length) cityResults.append(Object.assign(document.createElement("li"), {
      textContent: "没找到这个城市，可以试试英文名或拼音。",
    }));
  } catch {
    if (!request.signal.aborted) cityResults.replaceChildren(Object.assign(document.createElement("li"), {
      textContent: "暂时无法搜索城市，请稍后重试。",
    }));
  }
});

locate.addEventListener("click", () => {
  if (!navigator.geolocation) {
    status.textContent = "此浏览器无法定位，请手动搜索城市。";
    return;
  }
  locate.disabled = true;
  status.textContent = "正在获取你的位置…";
  const revision = ++locationChange;
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (revision !== locationChange) return;
    choose({
      name: "当前位置",
      lat: Number(coords.latitude.toFixed(1)),
      lon: Number(coords.longitude.toFixed(1)),
    });
    locate.focus();
  }, () => {
    if (revision !== locationChange) return;
    locate.disabled = false;
    status.textContent = "暂时无法取得位置，可以手动搜索城市。";
  }, { enableHighAccuracy: false, maximumAge: 300_000, timeout: 12_000 });
});
clear.addEventListener("click", () => { choose(null); cityInput.focus(); });
motion.addEventListener("change", () => {
  motionLevel = motion.value;
  save("motion", motionLevel);
  render();
});
demo.addEventListener("change", render);
reducedMotion.addEventListener("change", render);

const layers = scenes.map((scene) => {
  const canvas = scene.querySelector("canvas");
  return { scene, canvas, ctx: canvas.getContext("2d"), visible: false, width: 0, height: 0, dots: [] };
});
const precipitation = { rain: 54, downpour: 125, storm: 125, snow: 65 };
let animationId = 0;
let animation = { kind: "neutral", level: "off", wind: 0 };
let lastFrame = 0;

function syncAnimation() {
  const active = !document.hidden && animation.level !== "off" &&
    precipitation[animation.kind] && layers.some((layer) => layer.visible && layer.ctx);
  if (active && !animationId) {
    lastFrame = 0;
    animationId = requestAnimationFrame(draw);
  } else if (!active && animationId) {
    cancelAnimationFrame(animationId);
    animationId = 0;
  }
}

function updateAnimation(kind, level, wind) {
  if (kind !== animation.kind || level !== animation.level) {
    for (const layer of layers) {
      layer.ctx?.clearRect(0, 0, layer.width, layer.height);
      layer.dots = [];
    }
  }
  animation = { kind, level, wind };
  syncAnimation();
}

function draw(time) {
  animationId = requestAnimationFrame(draw);
  const elapsed = time - lastFrame;
  if (elapsed < (animation.level === "light" ? 32 : 15)) return;
  lastFrame = time;
  const step = Math.min(elapsed, 50) / 1000;
  const snow = animation.kind === "snow";
  for (const layer of layers) {
    if (!layer.visible || !layer.ctx) continue;
    const { width, height, ctx } = layer;
    if (!width || !height) continue;
    const count = Math.round(precipitation[animation.kind] * (animation.level === "light" ? 0.45 : 1));
    if (layer.dots.length !== count) layer.dots = Array.from({ length: count }, () => ({
      x: Math.random() * width, y: Math.random() * height, depth: Math.random(),
    }));
    ctx.clearRect(0, 0, width, height);
    for (const dot of layer.dots) {
      const drift = Math.min(100, 16 + animation.wind * 2.4);
      dot.x += (snow ? drift * 0.3 + Math.sin(time / 700 + dot.depth * 10) * 14 : drift) * step;
      dot.y += (snow ? 16 + dot.depth * 43 : 215 + dot.depth * 310) * step;
      if (dot.x > width + 10) dot.x = -10;
      if (dot.x < -10) dot.x = width + 10;
      if (dot.y > height + 14) {
        dot.y = -14;
        dot.x = Math.random() * width;
      }
      ctx.globalAlpha = 0.23 + dot.depth * 0.55;
      ctx.beginPath();
      if (snow) {
        ctx.fillStyle = "#fff";
        ctx.arc(dot.x, dot.y, 0.9 + dot.depth * 2.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = dot.depth > 0.5 ? "#edfaff" : "#628dac";
        ctx.lineWidth = 0.7 + dot.depth * 0.55;
        ctx.moveTo(dot.x, dot.y);
        ctx.lineTo(dot.x - drift * 0.037, dot.y - 7 - dot.depth * 17);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    if (!snow) for (let i = 0; i < (animation.kind === "rain" ? 3 : 6); i++) {
      const progress = (time / 1350 + i * 0.27) % 1;
      ctx.beginPath();
      ctx.strokeStyle = `rgba(219,239,250,${(1 - progress) * 0.65})`;
      ctx.ellipse(width * (0.22 + i * 0.105), height * (0.78 + i % 3 * 0.063),
        2 + progress * 15, 1 + progress * 4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

const resize = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const layer = layers.find(({ scene }) => scene === entry.target);
    const { width, height } = entry.contentRect;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    layer.width = width;
    layer.height = height;
    layer.canvas.width = Math.round(width * ratio);
    layer.canvas.height = Math.round(height * ratio);
    layer.ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
    layer.dots = [];
  }
});
const visibility = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    layers.find(({ scene }) => scene === entry.target).visible = entry.isIntersecting;
  }
  syncAnimation();
});
scenes.forEach((scene) => { resize.observe(scene); visibility.observe(scene); });
document.addEventListener("visibilitychange", () => {
  syncAnimation();
  if (!document.hidden) { render(); refresh(); }
});
window.addEventListener("online", () => { nextRefresh = 0; refresh(); });
setInterval(() => {
  if (!document.hidden) { render(); refresh(); }
}, 30_000);
render();
refresh();
