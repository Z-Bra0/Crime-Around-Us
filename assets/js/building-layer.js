// Close-up map detail is loaded from static tiles on the same origin as the page.
const AtlasBuildings = (() => {
  const assetDirectory = document.currentScript.dataset.assetDirectory;
  const {meters, keys} = AtlasBuildingTiles;
  const available = new Set(keys);
  const cached = new Map();
  const encoded = new Map();
  const pending = new Set();
  const retryAfter = new Map();
  let visible = [];
  let redraw = () => {};

  function register(key, payload) {
    encoded.set(key, payload);
  }

  function buildPath([startsX, startsY, edges], {x, y}) {
    const path = new Path2D();
    for (let index = 0; index < edges.length; index++) {
      const ring = edges[index];
      let worldX = x + startsX[index];
      let worldY = y + startsY[index];
      path.moveTo(worldX, worldY);
      for (let i = 0; i < ring.length; i += 2) {
        worldX += ring[i];
        worldY += ring[i + 1];
        path.lineTo(worldX, worldY);
      }
      path.closePath();
    }
    return path;
  }

  function load(tile) {
    const {key} = tile;
    const script = document.createElement("script");
    script.src = assetDirectory + key + ".js?format=columns";
    pending.add(key);
    script.onload = async () => {
      const payload = encoded.get(key);
      encoded.delete(key);
      try {
        cached.set(key, buildPath(await AtlasPayload.decode(payload), tile));
      } catch {
        retryAfter.set(key, Date.now() + 10000);
      } finally {
        finish();
      }
    };
    script.onerror = () => {
      retryAfter.set(key, Date.now() + 10000);
      finish();
    };
    function finish() {
      script.remove();
      pending.delete(key);
      const visibleKeys = new Set(visible.map(item => item.key));
      for (const saved of cached.keys()) {
        if (cached.size <= 48) break;
        if (!visibleKeys.has(saved)) cached.delete(saved);
      }
      if (visibleKeys.has(key)) redraw();
      loadVisible();
    }
    document.head.append(script);
  }

  function loadVisible() {
    const now = Date.now();
    for (const tile of visible) {
      if (pending.size >= 5) break;
      if (!cached.has(tile.key) && !pending.has(tile.key) && (retryAfter.get(tile.key) ?? 0) <= now) {
        load(tile);
      }
    }
  }

  function draw(ctx, northwest, southeast, scale, enabled, onRedraw) {
    visible = [];
    if (!enabled) return;
    redraw = onRedraw;
    const [left, top] = northwest;
    const [right, bottom] = southeast;
    const centerX = (left + right) / 2;
    const centerY = (top + bottom) / 2;
    for (let tx = Math.floor(left / meters); tx <= Math.floor(right / meters); tx++) {
      for (let ty = Math.floor(top / meters); ty <= Math.floor(bottom / meters); ty++) {
        const key = tx + "_" + ty;
        if (available.has(key)) visible.push({key, x: tx * meters, y: ty * meters});
      }
    }
    visible.sort((a, b) => (a.x + meters / 2 - centerX) ** 2 + (a.y + meters / 2 - centerY) ** 2 -
      ((b.x + meters / 2 - centerX) ** 2 + (b.y + meters / 2 - centerY) ** 2));
    loadVisible();
    ctx.fillStyle = "#a6bbc8";
    ctx.strokeStyle = "#576c7ab0";
    ctx.lineWidth = Math.min(.92, .28 + scale) / scale;
    ctx.lineJoin = "round";
    for (const {key, x, y} of visible) {
      const path = cached.get(key);
      if (!path) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, meters, meters);
      ctx.clip();
      ctx.fill(path);
      ctx.stroke(path);
      ctx.restore();
    }
  }

  return {draw, register};
})();
