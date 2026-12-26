(async () => {
  const byId = id => document.getElementById(id);
  const {t, number, compact, date, reportTerm} = AtlasI18n;
  AtlasI18n.initialize(byId("language-select"));
  const sidebar = document.querySelector(".sidebar");
  const canvas = byId("cartography");
  const ctx = canvas.getContext("2d");
  const initialMonth = AtlasMonthURL.selected(AtlasReports.months);
  let data;
  let neighborhoods;
  try {
    const [map, districtData] = await Promise.all([window.AtlasCityMap, AtlasNeighborhoods]);
    if (!map || !districtData) throw new Error("Map data unavailable");
    data = {...map, ...await AtlasReports.load(map.stations, initialMonth)};
    neighborhoods = districtData;
  } catch {
    const tip = byId("map-tip");
    byId("map-tip-label").textContent = t("loadError");
    tip.firstElementChild.hidden = true;
    AtlasI18n.onChange(() => { byId("map-tip-label").textContent = t("loadError"); });
    return;
  }

  let reportPoints = AtlasPointIndex.create(data.complaints);
  let reportStats = AtlasReportStats.create(data, reportPoints);
  const colors = data.categories.map(category => category.color);
  const fatalComplaintCategory = data.categories.findIndex(({id}) => id === "fatal");
  const mapIcons = AtlasMapIcons.create(scheduleDraw);
  let fatalComplaints = data.complaints.filter(report => report[3] === fatalComplaintCategory);
  const scaleBarMinPixels = 44;
  const boroughStatsScale = scaleBarMinPixels / 2000;
  const streetDetailScale = scaleBarMinPixels / 1000;
  const landmarkScale = scaleBarMinPixels / 300;
  const facilityScale = scaleBarMinPixels / 300;
  const fatalGroupSplitScale = scaleBarMinPixels / 300;
  const reportIconScale = scaleBarMinPixels / 150;
  const districtStatsScale = scaleBarMinPixels / 100;
  const buildingDetailScale = scaleBarMinPixels / 60;
  const zoomSettleDelay = 150;
  const boroughName = index => t("borough." + index);
  const boroughLabels = [[24550, 16800], [33000, 7400], [30100, 30300], [39200, 23100], [7300, 36500]];
  const poiColors = {
    station: "#8ce9dd", ferry: "#9cdcf9", rail: "#a0e8c1", bus: "#a5c7ff", hub: "#a7efdd",
    school: "#ffce92", hospital: "#ff99aa", custody: "#c9a4ff", police: "#9abaff", fire: "#ffab92",
  };
  const closeFacilityTypes = new Set(["school", "hospital", "custody", "police", "fire"]);
  const complaintIconGap = 34;
  const complaintMarkerSpacing = 22;
  const compactComplaintMarkerSpacing = 14;
  const complaintMarkerOffsets = [-2, -1, 0, 1, 2]
    .flatMap(dx => [-2, -1, 0, 1, 2].map(dy => [dx, dy]))
    .sort(([ax, ay], [bx, by]) => ax * ax + ay * ay - bx * bx - by * by);
  const facilityIconGap = 27;
  const facilityBadge = new Path2D(
    "M-6-11H6Q11-11 11-6V5Q11 10 6 10H3L0 13L-3 10H-6Q-11 10-11 5V-6Q-11-11-6-11Z",
  );
  const replacedSubway = new Set(AtlasAdditionalFacilities.replacedSubway.map(station => JSON.stringify(station)));
  const publicFacilities = [
    ...AtlasAdditionalFacilities.points,
    ...data.stations.filter(station => !replacedSubway.has(JSON.stringify(station)))
      .map(([name, x, y]) => [name, x, y, "station"]),
    ...data.facilities,
  ];
  const transportBadges = buildTransportBadges();
  const mapInfo = AtlasMapInfo.create(byId("map-info"), data, AtlasReportNews);
  const state = {
    mode: "walk", scope: "viewport", activeEndpoint: null, start: null, end: null, route: null, ids: null,
    category: -1, selectedComplaint: null,
  };
  let view = {x: 23000, y: 22000, scale: 0.018};
  let width = 1;
  let leftInset = 0;
  let height = 1;
  let minimumZoomScale = 0;
  let pixelRatio = 1;
  let request = 0;
  let viewHasChanged = false;
  let displayedArea;
  let viewportStatsTimer = 0;
  let drag;
  let complaintIconsOnScreen = [];
  let facilityIconsOnScreen = [];
  let fatalOverviewGroups;
  const complaintIconLayouts = new Map();
  let pendingComplaintLayout;
  let activeComplaintGroup = null;
  const mobile = window.matchMedia(
    "(max-width: 720px), (orientation: landscape) and (max-height: 500px) and (max-width: 1000px)",
  );
  let streetRoute;
  let subwayRoute;

  const markers = [
    {id: "bronx", point: [29275, 10118], date: "2026-09-29",
      link: "https://hudsonvalley.news12.com/2026/09/29/students-taken-into-custody-after-gun-incidents-at-bronx-brooklyn-schools/3bO7yWrkjBNiEO1e4YvkMw"},
    {id: "brooklyn", point: [27750, 26287], date: "2026-09-29",
      link: "https://hudsonvalley.news12.com/2026/09/29/students-taken-into-custody-after-gun-incidents-at-bronx-brooklyn-schools/3bO7yWrkjBNiEO1e4YvkMw"},
  ];
  const {bounds, pathLine} = AtlasBasemap;
  const basemap = AtlasBasemap.create(data, AtlasParks);
  const areaContext = document.createElement("canvas").getContext("2d");
  const wordmark = name => `../../assets/borough-logos/${name}.png`;
  const cityArea = {label: "NYC", logo: wordmark("nyc")};
  const boroughAreas = ["manhattan", "the-bronx", "brooklyn", "queens", "staten-island"]
    .map((slug, borough) => ({borough, slug, logo: wordmark(slug)}));
  const districtAreas = neighborhoods.map(([label, , , polygons]) => ({
    label, polygons, box: bounds(polygons.flat(2)),
  }));
  const areaName = area => area.label ?? boroughName(area.borough);
  const areaMenu = AtlasAreaMenu.create(byId("area-menu"), [cityArea, ...boroughAreas], areaName, area => {
    if (area === cityArea) recenterMap();
    else jumpToBorough(area.borough);
    sync();
  });
  const boroughBounds = data.names.map(name => bounds(data.boroughs[name].flat(2)));
  const cityBounds = bounds(boroughBounds.flatMap(box => [[box.minX, box.minY], [box.maxX, box.maxY]]));
  function mapCenterX() {
    return (width + leftInset) / 2;
  }

  function toScreen(point) {
    return [mapCenterX() + (point[0] - view.x) * view.scale, height / 2 + (point[1] - view.y) * view.scale];
  }

  function toWorld(point) {
    return [view.x + (point[0] - mapCenterX()) / view.scale, view.y + (point[1] - height / 2) / view.scale];
  }

  function pointsInView(index, ordered, left = leftInset) {
    return index.within(toWorld([left - 8, -8]), toWorld([width + 8, height + 8]), ordered);
  }

  function fitScale(box, margin) {
    return Math.min(
      (width - leftInset - margin * 2) / Math.max(250, box.maxX - box.minX),
      (height - margin * 2) / Math.max(250, box.maxY - box.minY),
    );
  }

  function centerOn(box, margin, {minScale = minimumZoomScale, maxScale = .55} = {}) {
    view = {x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2,
      scale: Math.min(maxScale, Math.max(minScale, fitScale(box, margin)))};
    scheduleDraw();
  }

  function cityOverviewMargin() {
    return Math.min(55, (width - leftInset) / 7, height / 7);
  }

  function resize() {
    const {width: w, height: h, left} = canvas.getBoundingClientRect();
    if (!w || !h) return;
    width = w;
    height = h;
    const tools = sidebar.getBoundingClientRect();
    leftInset = mobile.matches ? 0 : tools.right - left + 19;
    const atOverview = view.scale === minimumZoomScale;
    minimumZoomScale = Math.min(boroughStatsScale * .99, fitScale(cityBounds, cityOverviewMargin()));
    pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    if (!viewHasChanged || atOverview || view.scale < minimumZoomScale) showCityOverview();
    else scheduleDraw();
  }

  function scheduleDraw() {
    if (request) return;
    request = requestAnimationFrame(() => {
      request = 0;
      draw();
    });
  }

  function draw() {
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const water = ctx.createLinearGradient(width * .2, 0, width, height);
    water.addColorStop(0, "#277990");
    water.addColorStop(1, "#358ca0");
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(mapCenterX() - view.x * view.scale, height / 2 - view.y * view.scale);
    ctx.scale(view.scale, view.scale);
    const detailed = view.scale >= streetDetailScale;
    const reportLayout = currentComplaintIconLayout();
    const buildings = view.scale >= buildingDetailScale;
    basemap.draw(ctx, {
      northwest: toWorld([leftInset, 0]),
      southeast: toWorld([width, height]),
      scale: view.scale,
      detailed,
      buildings,
      showRail: view.scale >= facilityScale && state.mode === "subway",
      onRedraw: scheduleDraw,
    });
    ctx.restore();
    refreshViewportStats();
    complaintIconsOnScreen = drawComplaints(detailed, reportLayout);
    facilityIconsOnScreen = view.scale >= facilityScale ? drawFacilities(reportLayout) : [];
    drawCases();
    if (state.route) drawRoute();
    drawComplaintIcons(complaintIconsOnScreen);
    drawFacilityIcons(facilityIconsOnScreen);
    drawAreaNames();
    if (detailed && !reportLayout && state.selectedComplaint?.[3] !== fatalComplaintCategory) drawSelectedComplaint();
    drawPin(state.start?.point, "A");
    drawPin(state.end?.point, "B");
    const scale = byId("scale-bar");
    const nice = [60, 100, 150, 200, 250, 300, 500, 1000, 2000, 5000, 10000]
      .find(value => value * view.scale >= scaleBarMinPixels) || 10000;
    scale.style.width = `${nice * view.scale}px`;
    scale.textContent = nice >= 1000 ? t("kilometers", {value: number(nice / 1000)}) : t("meters", {value: number(nice)});
  }

  function drawComplaints(detailed, layout) {
    if (layout) return visibleComplaintIconLayout(layout);

    const showFatalOverview = view.scale < fatalGroupSplitScale;
    const glyphs = showFatalOverview ? visibleFatalOverviewGroups() : [];
    if (!detailed) return Array.from(placeComplaintMarkers(glyphs));

    const paths = colors.map(() => new Path2D());
    const markerBuckets = new Map();
    const routeIds = state.scope === "route" ? state.ids : null;
    const radius = routeIds ? 2.8 : Math.max(1.8, Math.min(3, view.scale * 12));
    // Avoid repeatedly painting the same category in dense areas at the dot zoom levels.
    const dotSpacing = Math.max(2, Math.round(.4 / view.scale));
    const columns = Math.ceil((width + 16) / dotSpacing);
    const rows = Math.ceil((height + 16) / dotSpacing);
    const dotCells = new Uint16Array(columns * rows);
    for (const report of pointsInView(reportPoints, !showFatalOverview, routeIds ? 0 : leftInset)) {
      const fatal = report[3] === fatalComplaintCategory;
      if ((showFatalOverview && fatal) || !matchesCategory(report)) continue;
      if (routeIds && !routeIds.has(report[6])) continue;
      if (!fatal && report === state.selectedComplaint) continue;
      const screen = toScreen(report);
      const [sx, sy] = screen;
      if (!(routeIds ? visible(sx, sy) : inViewport(screen))) continue;
      if (fatal && complaintMarkerFits(sx, sy)) {
        collectComplaintIcon(glyphs, markerBuckets, report, sx, sy);
        continue;
      }
      const cell = Math.floor((sy + 8) / dotSpacing) * columns + Math.floor((sx + 8) / dotSpacing);
      const categoryBit = 1 << report[3];
      if (dotCells[cell] & categoryBit) continue;
      dotCells[cell] |= categoryBit;
      const path = paths[report[3]];
      path.moveTo(sx + radius, sy);
      path.arc(sx, sy, radius, 0, Math.PI * 2);
    }
    ctx.strokeStyle = "#514553";
    ctx.lineWidth = .7;
    paths.forEach((path, index) => {
      ctx.fillStyle = colors[index];
      ctx.fill(path);
      ctx.stroke(path);
    });
    return Array.from(placeComplaintMarkers(glyphs));
  }

  function collectComplaintIcon(glyphs, markerBuckets, report, x, y) {
    const fatal = report[3] === fatalComplaintCategory;
    const kind = report[3];
    if (!markerBuckets.has(kind)) markerBuckets.set(kind, new Map());
    const buckets = markerBuckets.get(kind);
    const key = fatal ? `${report[0]},${report[1]}` : markerCell(x, y, complaintIconGap);
    const nearby = fatal ? buckets.get(key) : nearbyMarker(buckets, x, y, complaintIconGap);
    if (nearby) {
      nearby[2].push(report);
    } else {
      const marker = [x, y, [report]];
      buckets.set(key, marker);
      glyphs.push(marker);
    }
  }

  function* buildComplaintIconLayout(scale) {
    const glyphs = [];
    const markerBuckets = new Map();
    // Project once at the scale bar's threshold, then keep the layout in map coordinates.
    for (const [index, report] of data.complaints.entries()) {
      collectComplaintIcon(glyphs, markerBuckets, report, report[0] * scale, report[1] * scale);
      if (index % 512 === 0) yield;
    }
    const reserved = Array.from(transportBadges, ([, x, y]) => [x * scale, y * scale]);
    const markers = [];
    const occupied = new Map();
    for (const [x, y, reports] of placeComplaintMarkers(glyphs, () => true, reserved)) {
      occupied.set(markerCell(x, y, facilityIconGap), [x, y]);
      markers.push([x / scale, y / scale, reports]);
      if (markers.length % 256 === 0) yield;
    }
    for (const [x, y] of reserved) occupied.set(markerCell(x, y, facilityIconGap), [x, y]);
    const facilities = new Set(transportBadges);
    for (const facility of publicFacilities) {
      if (facilities.has(facility)) continue;
      const [, x, y] = facility;
      if (reserveFacilityBadge(occupied, x * scale, y * scale)) facilities.add(facility);
    }
    return {markerPoints: AtlasPointIndex.create(markers), facilities};
  }

  async function prepareComplaintIconLayout(job) {
    const work = buildComplaintIconLayout(job.scale);
    let deadline = performance.now() + 10;
    let step = work.next();
    while (!step.done) {
      if (performance.now() >= deadline) {
        await new Promise(resolve => setTimeout(resolve, 0));
        if (pendingComplaintLayout !== job) return;
        deadline = performance.now() + 10;
      }
      step = work.next();
    }
    complaintIconLayouts.set(job.scale, step.value);
    pendingComplaintLayout = null;
    scheduleDraw();
  }

  function currentComplaintIconLayout() {
    if (view.scale < reportIconScale) {
      pendingComplaintLayout = null;
      return null;
    }
    const scale = view.scale >= buildingDetailScale ? buildingDetailScale
      : view.scale >= districtStatsScale ? districtStatsScale : reportIconScale;
    const layout = complaintIconLayouts.get(scale);
    if (layout) {
      pendingComplaintLayout = null;
      return layout;
    }
    if (pendingComplaintLayout?.scale !== scale) {
      pendingComplaintLayout = {scale};
      prepareComplaintIconLayout(pendingComplaintLayout);
    }
    return null;
  }

  function visibleComplaintIconLayout(layout) {
    const glyphs = [];
    for (const marker of pointsInView(layout.markerPoints, true)) {
      const [x, y] = toScreen(marker);
      if (!complaintMarkerFits(x, y)) continue;
      const reports = state.category < 0 && state.scope !== "route" ? marker[2] : marker[2].filter(matchesDisplay);
      if (reports.length) glyphs.push([x, y, reports]);
    }
    return glyphs;
  }

  function makeFatalOverviewGroups() {
    const scale = Math.max(minimumZoomScale, scaleBarMinPixels / 5000);
    const centerX = (cityBounds.minX + cityBounds.maxX) / 2;
    const centerY = (cityBounds.minY + cityBounds.maxY) / 2;
    const buckets = new Map();
    const groups = [];
    for (const report of fatalComplaints) {
      const x = mapCenterX() + (report[0] - centerX) * scale;
      const y = height / 2 + (report[1] - centerY) * scale;
      const nearby = nearbyMarker(buckets, x, y, complaintIconGap);
      if (nearby) {
        nearby[2].push(report);
      } else {
        const group = [report];
        groups.push(group);
        buckets.set(markerCell(x, y, complaintIconGap), [x, y, group]);
      }
    }
    return groups;
  }

  function visibleFatalOverviewGroups() {
    if (state.category >= 0 && state.category !== fatalComplaintCategory) return [];
    // Cache the overview groups once, independently of subsequent zoom and pan.
    fatalOverviewGroups ??= makeFatalOverviewGroups();
    const glyphs = [];
    for (const group of fatalOverviewGroups) {
      const reports = state.scope === "route" ? group.filter(report => state.ids.has(report[6])) : group;
      for (const report of reports) {
        const [x, y] = toScreen(report);
        if (!complaintMarkerFits(x, y)) continue;
        glyphs.push([x, y, reports]);
        break;
      }
    }
    return glyphs;
  }

  function complaintMarkerFits(x, y) {
    return x >= leftInset + 10 && x <= width - 25 && y >= 16 && y <= height - 10;
  }

  function* placeComplaintMarkers(glyphs, fits = complaintMarkerFits, reserved = []) {
    const occupied = new Map();
    const compactOccupied = new Map();
    for (const [x, y] of reserved) {
      occupied.set(markerCell(x, y, complaintMarkerSpacing), [x, y]);
      compactOccupied.set(markerCell(x, y, compactComplaintMarkerSpacing), [x, y]);
    }
    // Keep the larger groups closest to their original map positions.
    glyphs.sort((a, b) => b[2].length - a[2].length);
    for (const glyph of glyphs) {
      const marker = findComplaintMarkerPosition(glyph, occupied, complaintMarkerSpacing, fits)
        || findComplaintMarkerPosition(glyph, compactOccupied, compactComplaintMarkerSpacing, fits)
        || glyph;
      const [x, y] = marker;
      occupied.set(markerCell(x, y, complaintMarkerSpacing), marker);
      compactOccupied.set(markerCell(x, y, compactComplaintMarkerSpacing), marker);
      yield marker;
    }
  }

  function findComplaintMarkerPosition(glyph, occupied, spacing, fits) {
    const [x, y, reports] = glyph;
    for (const [dx, dy] of complaintMarkerOffsets) {
      const sx = x + dx * spacing;
      const sy = y + dy * spacing;
      if (fits(sx, sy) && !nearbyMarker(occupied, sx, sy, spacing)) return [sx, sy, reports];
    }
    return null;
  }

  function markerCell(sx, sy, gap) {
    return `${Math.floor(sx / gap)},${Math.floor(sy / gap)}`;
  }

  function nearbyMarker(buckets, sx, sy, gap) {
    const x = Math.floor(sx / gap);
    const y = Math.floor(sy / gap);
    let closest = buckets.get(markerCell(sx, sy, gap));
    let distance = gap;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const marker = buckets.get(`${x + dx},${y + dy}`);
        if (!marker) continue;
        const candidate = Math.hypot(marker[0] - sx, marker[1] - sy);
        if (candidate < distance) {
          closest = marker;
          distance = candidate;
        }
      }
    }
    return closest;
  }

  function drawComplaintIcons(glyphs) {
    if (!glyphs.length) return;
    ctx.save();
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    for (const [x, y, reports] of glyphs) {
      const {id} = data.categories[reports[0][3]];
      ctx.save();
      ctx.translate(x, y);
      mapIcons.draw(ctx, id, 0, 0, 18);
      // Filtering can rebuild the group array on every draw.
      const selected = activeComplaintGroup
        ? reports.length === activeComplaintGroup.length && reports.every((report, i) => report === activeComplaintGroup[i])
        : state.selectedComplaint && reports.includes(state.selectedComplaint);
      if (selected) {
        ctx.beginPath();
        ctx.moveTo(-6, 10);
        ctx.lineTo(6, 10);
        ctx.strokeStyle = "#ffe29d";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      if (reports.length > 1) {
        const count = compact(reports.length);
        ctx.font = "700 10px system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.strokeStyle = "#251e29";
        ctx.lineWidth = 2.8;
        ctx.strokeText(count, 8, -9);
        ctx.fillStyle = "#fffdf4";
        ctx.fillText(count, 8, -9);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawSelectedComplaint() {
    const report = state.selectedComplaint;
    if (!report || !matchesDisplay(report)) return;
    const [x, y] = toScreen(report);
    if (!visible(x, y)) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = "#211b2c";
    ctx.fill();
    ctx.strokeStyle = "#fff7e7";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = colors[report[3]];
    ctx.fill();
    ctx.restore();
  }

  function inScope(report) {
    if (state.scope === "route") return state.ids.has(report[6]);
    return inViewport(toScreen(report));
  }

  function inViewport([x, y]) {
    return x >= leftInset && x < width && y >= 0 && y < height;
  }

  function matchesCategory(report) {
    return state.category < 0 || report[3] === state.category;
  }

  function matchesDisplay(report) {
    return matchesCategory(report) && inScope(report);
  }

  function visible(x, y) {
    return x >= -8 && x < width + 8 && y >= -8 && y < height + 8;
  }

  function drawAreaNames() {
    const showNeighborhoods = view.scale >= streetDetailScale;
    const places = showNeighborhoods
      ? neighborhoods
      : boroughLabels.map(([x, y], index) => [boroughName(index), x, y]);
    const boxes = [state.start?.point, state.end?.point, ...visibleCaseMarkers().map(marker => marker.point)]
      .filter(Boolean)
      .map(point => {
        const [x, y] = toScreen(point);
        return [x - 16, y - 13, x + 16, y + 13];
      });
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    if (view.scale >= landmarkScale) drawLandmarkNames(boxes);
    ctx.font = showNeighborhoods ? "700 12px system-ui, sans-serif" : "800 14px system-ui, sans-serif";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "#29433e";
    for (const [name, worldX, worldY] of places) {
      const [x, y] = toScreen([worldX, worldY]);
      if (!visible(x, y)) continue;
      const lines = showNeighborhoods ? labelLines(name) : [name];
      const halfWidth = Math.max(...lines.map(line => ctx.measureText(line).width)) / 2 + 8;
      const halfHeight = lines.length * 14 / 2 + 3;
      const box = [x - halfWidth, y - halfHeight, x + halfWidth, y + halfHeight];
      if (!canPlaceMapLabel(box, boxes)) continue;

      boxes.push(box);
      ctx.fillStyle = showNeighborhoods ? "#fffbee" : "#f4f1d7";
      lines.forEach((line, row) => {
        const baseline = y + (row - (lines.length - 1) / 2) * 14;
        ctx.strokeText(line, x, baseline);
        ctx.fillText(line, x, baseline);
      });
    }
  }

  function canPlaceMapLabel(box, occupied) {
    return box[0] >= leftInset + 7 && box[2] <= width - 7 && box[1] >= 57 && box[3] <= height - 32 &&
      !occupied.some(([left, top, right, bottom]) =>
        box[0] < right && box[2] > left && box[1] < bottom && box[3] > top);
  }

  function drawLandmarkNames(boxes) {
    ctx.font = "750 13px system-ui, sans-serif";
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#283a38";
    for (const [name, worldX, worldY] of AtlasLandmarks) {
      const [x, anchorY] = toScreen([worldX, worldY]);
      if (!visible(x, anchorY)) continue;
      const padding = ctx.measureText(name).width / 2 + 7;
      for (const offset of [-16, -26, 20]) {
        const y = anchorY + offset;
        const box = [x - padding, y - 10, x + padding, y + 10];
        if (!canPlaceMapLabel(box, boxes)) continue;
        boxes.push(box);
        ctx.fillStyle = "#fff0bd";
        ctx.strokeText(name, x, y);
        ctx.fillText(name, x, y);
        break;
      }
    }
  }

  function labelLines(name) {
    if (ctx.measureText(name).width <= 138) return [name];
    let balanced;
    let best = Infinity;
    for (const delimiter of name.matchAll(/[- ]/g)) {
      const breakAt = delimiter.index + 1;
      const lines = [name.slice(0, breakAt).trim(), name.slice(breakAt).trim()];
      const width = Math.max(...lines.map(line => ctx.measureText(line).width));
      const score = width + (delimiter[0] === "-" ? 0 : 14);
      if (width <= 138 && score < best) {
        balanced = lines;
        best = score;
      }
    }
    if (balanced) return balanced;
    const parts = name.split(/(?<=-)|\s+/);
    const lines = [parts[0]];
    for (const part of parts.slice(1)) {
      const last = lines.length - 1;
      const next = lines[last] + (lines[last].endsWith("-") ? "" : " ") + part;
      if (ctx.measureText(next).width <= 138) lines[last] = next;
      else lines.push(part);
    }
    return lines;
  }

  function reserveFacilityBadge(buckets, x, y) {
    if (nearbyMarker(buckets, x, y, facilityIconGap)) return false;
    buckets.set(markerCell(x, y, facilityIconGap), [x, y]);
    return true;
  }

  function buildTransportBadges() {
    const buckets = new Map();
    const badges = new Set();
    for (const facility of publicFacilities) {
      const [, x, y, type] = facility;
      if (!closeFacilityTypes.has(type) && reserveFacilityBadge(buckets, x * facilityScale, y * facilityScale)) {
        badges.add(facility);
      }
    }
    return badges;
  }

  function facilityVisibleAtScale(type) {
    return view.scale >= reportIconScale || !closeFacilityTypes.has(type);
  }

  function drawFacilities(layout) {
    const badges = layout?.facilities ?? transportBadges;
    const glyphs = [];
    for (const facility of publicFacilities) {
      const [, x, y, type] = facility;
      if (!facilityVisibleAtScale(type)) continue;
      const [sx, sy] = toScreen([x, y]);
      if (!visible(sx, sy)) continue;
      if (sx >= leftInset + 12 && sx <= width - 12 && sy >= 12 && sy <= height - 14 &&
          badges.has(facility)) {
        glyphs.push([sx, sy, facility]);
        continue;
      }
      ctx.fillStyle = poiColors[type];
      if (type === "hospital") {
        ctx.fillRect(sx - 3, sy - 1, 6, 2);
        ctx.fillRect(sx - 1, sy - 3, 2, 6);
      } else {
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      }
    }
    return glyphs;
  }

  function drawFacilityIcons(glyphs) {
    if (!glyphs.length) return;
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#20232e";
    for (const [x, y, facility] of glyphs) {
      const type = facility[3];
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = poiColors[type];
      ctx.fill(facilityBadge);
      ctx.stroke(facilityBadge);
      mapIcons.draw(ctx, type, 0, -.5, 16);
      ctx.restore();
    }
    ctx.restore();
  }

  function visibleCaseMarkers() {
    return view.scale >= reportIconScale ? markers.filter(({date}) => date >= data.start && date < data.end) : [];
  }

  function drawCases() {
    for (const marker of visibleCaseMarkers()) {
      const [x, y] = toScreen(marker.point);
      if (!visible(x, y)) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "#ffd2aa";
      ctx.strokeStyle = "#513654";
      ctx.lineWidth = 1.25;
      ctx.fillRect(-2.75, -2.75, 5.5, 5.5);
      ctx.strokeRect(-2.75, -2.75, 5.5, 5.5);
      ctx.restore();
    }
  }

  function drawRoute() {
    const line = new Path2D();
    for (const part of state.route.surface) pathLine(line, part.map(toScreen));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#ff8da82b";
    ctx.lineWidth = 2 * Number(byId("radius").value) * view.scale;
    ctx.stroke(line);
    ctx.strokeStyle = "#2b1634";
    ctx.lineWidth = 7;
    ctx.stroke(line);
    ctx.strokeStyle = "#f57eb9";
    ctx.lineWidth = 5;
    ctx.stroke(line);
    ctx.strokeStyle = "#ffe0c3";
    ctx.lineWidth = 2.2;
    ctx.stroke(line);
    if (state.route.underground) {
      const transit = new Path2D();
      pathLine(transit, state.route.underground.map(toScreen));
      ctx.strokeStyle = "#251c38";
      ctx.lineWidth = 8;
      ctx.stroke(transit);
      ctx.strokeStyle = "#88d6fd";
      ctx.lineWidth = 3.5;
      ctx.setLineDash([6, 4]);
      ctx.stroke(transit);
      ctx.setLineDash([]);
      for (const point of state.route.underground) {
        const [x, y] = toScreen(point);
        ctx.beginPath();
        ctx.arc(x, y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = "#c0efff";
        ctx.fill();
      }
    }
  }

  function drawPin(point, label) {
    if (!point) return;
    const [x, y] = toScreen(point);
    ctx.beginPath();
    ctx.arc(x, y, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffd1b0";
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#542e52";
    ctx.stroke();
    ctx.fillStyle = "#271b31";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 12px monospace";
    ctx.fillText(label, x, y + .5);
  }

  function changeZoom(factor, at = [mapCenterX(), height / 2]) {
    deferViewportStats();
    const scale = view.scale * factor;
    if (scale <= minimumZoomScale) {
      showCityOverview();
      return;
    }
    const anchor = toWorld(at);
    view.scale = Math.min(0.85, scale);
    const after = toWorld(at);
    view.x += anchor[0] - after[0];
    view.y += anchor[1] - after[1];
    viewHasChanged = true;
    scheduleDraw();
  }

  function regionAt(point) {
    return basemap.boroughPaths.findIndex(path => areaContext.isPointInPath(path, ...point, "evenodd"));
  }

  function currentArea() {
    if (view.scale < boroughStatsScale) return cityArea;
    if (view.scale >= districtStatsScale) {
      const district = districtAreas.find(area => AtlasReportStats.contains(area, view.x, view.y));
      if (district) return district;
    }
    return boroughAreas[regionAt([view.x, view.y])] || cityArea;
  }

  function viewportStatsDeferred() {
    return viewportStatsTimer !== 0 || pointers.size > 1;
  }

  function refreshViewportStats() {
    if (state.scope !== "viewport" || viewportStatsDeferred()) return;
    const area = currentArea();
    if (area !== displayedArea) updateStats(area);
  }

  function cancelViewportStatsDelay() {
    clearTimeout(viewportStatsTimer);
    viewportStatsTimer = 0;
  }

  function deferViewportStats() {
    if (state.scope !== "viewport") return;
    clearTimeout(viewportStatsTimer);
    viewportStatsTimer = setTimeout(() => {
      viewportStatsTimer = 0;
      refreshViewportStats();
    }, zoomSettleDelay);
  }

  function sync() {
    if ((state.selectedComplaint && !matchesDisplay(state.selectedComplaint)) ||
        activeComplaintGroup?.some(report => !matchesDisplay(report))) closeInfo();
    byId("clear-route").hidden = !byId("start-address").value && !byId("end-address").value;
    syncMapControls();
    const subway = state.route?.underground;
    byId("rail-key").hidden = byId("transit").hidden = !subway;
    byId("radius-label").textContent = t(state.mode === "subway" ? "walkingRadius" : "radius");
    if (subway) {
      const {lines, boarding, leaving, stationIds} = state.route;
      byId("transit").textContent = t("transitSummary", {
        lines: lines.join(" / "), stops: number(new Set(stationIds).size), boarding, leaving,
      });
    }
    byId("edit-route").hidden = !state.route;
    sidebar.classList.toggle("compact-route", !!state.route && !editingRoute());
    byId("route-title").textContent = state.route && mobile.matches
      ? `${endpointLabel(state.start)} → ${endpointLabel(state.end)}` : t("routeTitle");
    byId("scopes").hidden = !state.route;
    for (const button of document.querySelectorAll("[data-scope]")) {
      button.setAttribute("aria-pressed", button.dataset.scope === state.scope);
    }
    byId("reset-filter").hidden = state.category < 0;
    updateStats();
    scheduleDraw();
  }

  function syncMapControls() {
    byId("start-button").setAttribute("aria-pressed", state.activeEndpoint === "start");
    byId("end-button").setAttribute("aria-pressed", state.activeEndpoint === "end");
    byId("browse").hidden = !state.activeEndpoint;
    canvas.style.cursor = state.activeEndpoint ? "crosshair" : "grab";
    const tip = byId("map-tip");
    tip.hidden = !state.activeEndpoint;
    if (state.activeEndpoint) {
      const start = state.activeEndpoint === "start";
      tip.firstElementChild.textContent = start ? "A" : "B";
      byId("map-tip-label").textContent = t(start ? "pickStart" : "pickEnd");
    }
  }

  const breakdown = byId("breakdown");
  const rawCategories = document.createElement("div");
  rawCategories.className = "raw-categories";
  const rawList = document.createElement("ul");
  rawCategories.append(rawList);
  rawCategories.hidden = true;
  let rawKey = "";
  let section;
  let currentGroup;
  const categories = data.categories.map(({group, id}, index) => {
    if (group !== currentGroup) {
      currentGroup = group;
      section = document.createElement("div");
      section.className = "category-group";
      const heading = document.createElement("h3");
      heading.dataset.i18n = "group." + group;
      section.append(heading);
      breakdown.append(section);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "category";
    const icon = mapIcons.image(id);
    icon.className = "category-icon";
    const label = document.createElement("span");
    label.dataset.i18n = "category." + id;
    const bar = document.createElement("span");
    bar.className = "bar";
    bar.setAttribute("aria-hidden", "true");
    const fill = document.createElement("i");
    fill.style.background = colors[index];
    bar.append(fill);
    button.append(icon, label, bar, document.createElement("strong"));
    button.addEventListener("click", () => {
      state.category = state.category === index ? -1 : index;
      sync();
    });
    section.append(button);
    return button;
  });

  function updateStats(area = state.scope === "viewport"
    ? (viewportStatsDeferred() && displayedArea) || currentArea()
    : null) {
    displayedArea = area;
    const {counts, offenses, total} = area ? reportStats.forArea(area) : reportStats.forRoute(state.ids);
    const filtered = state.category >= 0;
    byId("total").textContent = number(filtered ? counts[state.category] : total);
    byId("total-unit").textContent = filtered
      ? t("filteredReports", {category: t("category." + data.categories[state.category].id), total: number(total)})
      : t(total === 1 ? "reportUnitOne" : "reportUnit");
    const radius = byId("radius").value;
    const heading = byId("stats-label");
    const caption = byId("scope-caption");
    const metricArea = byId("metric-area");
    const routeScope = state.scope === "route";
    heading.hidden = caption.hidden = !routeScope;
    metricArea.hidden = routeScope;
    areaMenu.update(area);
    if (routeScope) {
      heading.textContent = t("routeHeading." + state.mode);
      caption.textContent = t("routeCaption." + state.mode, {radius: number(radius)});
    } else {
      metricArea.textContent = areaName(area);
    }
    const max = Math.max(1, ...counts);
    categories.forEach((button, index) => {
      button.setAttribute("aria-pressed", state.category === index);
      button.querySelector(".bar i").style.width = counts[index] / max * 100 + "%";
      button.querySelector("strong").textContent = number(counts[index]);
    });
    updateRawCategories(offenses[state.category]);
  }

  function updateRawCategories(counts) {
    rawList.setAttribute("aria-label", t("rawCategories"));
    rawCategories.hidden = state.category < 0;
    if (rawCategories.hidden) return;
    const button = categories[state.category];
    if (button.nextElementSibling !== rawCategories) button.after(rawCategories);
    const rows = Array.from(counts).sort(([a, aCount], [b, bCount]) => bCount - aCount || a.localeCompare(b));
    const key = JSON.stringify(rows);
    if (key === rawKey) return;
    rawKey = key;
    rawList.replaceChildren(...(rows.length ? rows : [[t("emptyCategory"), 0]]).map(([label, count]) => {
      const item = document.createElement("li");
      const name = document.createElement("span");
      const amount = document.createElement("strong");
      name.textContent = reportTerm("offense", label) || t("unknownOffense");
      amount.textContent = number(count);
      item.append(name, amount);
      return item;
    }));
  }

  function setComplaintSelection(report, group) {
    if (state.selectedComplaint === report && activeComplaintGroup === group) return;
    state.selectedComplaint = report;
    activeComplaintGroup = group;
    scheduleDraw();
  }

  function showInfo(info, reports = null) {
    setComplaintSelection(info?.report || null, reports);
    mapInfo.show(info, reports);
  }

  function closeInfo() {
    setComplaintSelection(null, null);
    mapInfo.close();
  }

  function complaintIconAt(x, y) {
    let icon;
    let iconDistance = 10;
    for (const glyph of complaintIconsOnScreen) {
      const distance = Math.hypot(glyph[0] - x, glyph[1] - y);
      if (distance <= iconDistance) {
        icon = glyph;
        iconDistance = distance;
      }
    }
    return icon || complaintIconsOnScreen.find(([sx, sy, reports]) => reports.length > 1 &&
      x >= sx + 6 && x <= sx + 8 + compact(reports.length).length * 6 &&
      Math.abs(y - (sy - 9)) <= 6);
  }

  function showFacility([title, , , type, details]) {
    showInfo(() => ({
      title,
      description: type === "hub"
        ? details.map(([mode, name, service]) =>
          `${mode === "station" ? t("facility.station") : service} · ${name}`).join("\n")
        : [t("facility." + type), details].filter(Boolean).join("\n"),
    }));
  }

  function explore(point) {
    const detailed = view.scale >= streetDetailScale;
    const tolerance = 10 / view.scale;
    const near = (x, y) => Math.hypot(x - point[0], y - point[1]) <= tolerance;
    const marker = visibleCaseMarkers().find(item => near(...item.point));
    if (marker) {
      showInfo(() => ({
        title: t(`case.${marker.id}.title`),
        description: [t("caseSummary", {date: date(marker.date)}), t(`case.${marker.id}.note`)].join("\n"),
        url: marker.link,
      }));
      return;
    }
    const [x, y] = toScreen(point);
    const facilityIcon = facilityIconsOnScreen.find(([sx, sy]) =>
      areaContext.isPointInPath(facilityBadge, x - sx, y - sy));
    if (facilityIcon) {
      showFacility(facilityIcon[2]);
      return;
    }
    const hit = complaintIconAt(x, y);
    if (hit) {
      const reports = hit[2];
      if (reports.length === 1) showInfo(mapInfo.complaintDetails(reports[0]));
      else showInfo(null, reports);
      return;
    }
    if (!detailed && state.scope !== "route") {
      closeInfo();
      const borough = regionAt(point);
      if (borough >= 0) jumpToBorough(borough);
      return;
    }
    if (detailed) {
      if (view.scale >= facilityScale) {
        const facility = publicFacilities.find(([, x, y, type]) =>
          facilityVisibleAtScale(type) && Math.hypot(x - point[0], y - point[1]) <= 5 / view.scale);
        if (facility) {
          showFacility(facility);
          return;
        }
      }
      let closest;
      let gap = tolerance;
      const [x, y] = point;
      const candidates = reportPoints.within([x - tolerance, y - tolerance], [x + tolerance, y + tolerance], true);
      for (const report of candidates) {
        if (!matchesDisplay(report)) continue;
        const distance = Math.hypot(report[0] - x, report[1] - y);
        if (distance < gap) {
          closest = report;
          gap = distance;
        }
      }
      if (closest) {
        showInfo(mapInfo.complaintDetails(closest));
        return;
      }
    }
    closeInfo();
  }

  function pick(point) {
    viewHasChanged = true;
    if (!state.activeEndpoint) {
      explore(point);
      return;
    }
    const borough = regionAt(point);
    if (borough < 0) {
      setStatus("invalidPoint");
      return;
    }
    selectEndpoint(state.activeEndpoint, point, "", false, borough);
  }

  function endpointLabel(endpoint) {
    return endpoint.borough === undefined ? endpoint.label : t("mapPoint", {borough: boroughName(endpoint.borough)});
  }

  function selectEndpoint(endpoint, point, label, focusRoute, borough) {
    viewHasChanged = true;
    closeInfo();
    state[endpoint] = {point, label, borough};
    addresses[endpoint].setLabel(endpointLabel(state[endpoint]));
    state.activeEndpoint = focusRoute ? null : !state.start ? "start" : !state.end ? "end" : null;
    calculate(focusRoute);
  }

  let statusKey = "";
  function setStatus(key) {
    statusKey = key;
    const status = byId("route-status");
    status.textContent = key ? t(key) : "";
    status.hidden = !key;
  }

  function calculate(focusRoute) {
    if (state.scope === "route") state.scope = "viewport";
    state.ids = null;
    state.route = null;
    setStatus("");
    if (state.start && state.end) {
      if (!streetRoute) streetRoute = AtlasRouting.makeStreetRouter(data.nodes, data.segments);
      if (state.mode === "subway") {
        if (!subwayRoute) subwayRoute = AtlasRouting.makeSubwayRouter(data.stations, data.transit, streetRoute);
        state.route = subwayRoute(state.start.point, state.end.point);
      } else {
        const path = streetRoute(state.start.point, state.end.point, state.mode);
        if (path) state.route = {surface: [path]};
      }
      if (state.route) {
        state.scope = "route";
        recount();
        if (focusRoute) centerOn(bounds([...state.route.surface.flat(), ...(state.route.underground || [])]),
          Math.min(100, width / 6, height / 6));
      } else {
        setStatus("noRoute");
      }
    }
    sync();
  }

  function recount() {
    if (state.route) state.ids = AtlasRouting.complaintIds(state.route, data.complaints, Number(byId("radius").value));
  }

  const pointers = new Map();
  function localPoint(event) {
    const box = canvas.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }
  function beginGesture(moved) {
    const [[x, y], other] = pointers.values();
    if (other) {
      const middle = [(x + other[0]) / 2, (y + other[1]) / 2];
      drag = {anchor: toWorld(middle), scale: view.scale,
        distance: Math.max(1, Math.hypot(x - other[0], y - other[1])), moved: true};
    } else {
      drag = {x, y, worldX: view.x, worldY: view.y, moved};
    }
  }
  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, localPoint(event));
    beginGesture(false);
  });
  canvas.addEventListener("pointermove", event => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, localPoint(event));
    const [[x, y], other] = pointers.values();
    if (other) {
      deferViewportStats();
      const distance = Math.hypot(x - other[0], y - other[1]);
      const scale = drag.scale * distance / drag.distance;
      if (scale <= minimumZoomScale) {
        showCityOverview();
      } else {
        view.scale = Math.min(.85, scale);
        view.x = drag.anchor[0] - ((x + other[0]) / 2 - mapCenterX()) / view.scale;
        view.y = drag.anchor[1] - ((y + other[1]) / 2 - height / 2) / view.scale;
      }
    } else {
      if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 5) return;
      drag.moved = true;
      view.x = drag.worldX - (x - drag.x) / view.scale;
      view.y = drag.worldY - (y - drag.y) / view.scale;
    }
    viewHasChanged = true;
    canvas.style.cursor = "grabbing";
    scheduleDraw();
  });
  function finishGesture(event) {
    const wasPinching = pointers.size > 1;
    if (!pointers.delete(event.pointerId)) return;
    if (wasPinching && pointers.size === 1) deferViewportStats();
    // A remaining finger may pan, but lifting it must never choose an endpoint.
    if (pointers.size) return beginGesture(true);
    if (!drag.moved && event.type === "pointerup") pick(toWorld(localPoint(event)));
    drag = null;
    canvas.style.cursor = state.activeEndpoint ? "crosshair" : "grab";
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(type, finishGesture);
  }
  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    changeZoom(Math.exp(-Math.max(-140, Math.min(140, event.deltaY)) * .0035), localPoint(event));
  }, {passive: false});
  canvas.addEventListener("keydown", event => {
    const arrows = {ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]};
    if (event.key === "+" || event.key === "=") changeZoom(1.42);
    else if (event.key === "-") changeZoom(1 / 1.42);
    else if (arrows[event.key]) {
      view.x += arrows[event.key][0] * 70 / view.scale;
      view.y += arrows[event.key][1] * 70 / view.scale;
      viewHasChanged = true;
      scheduleDraw();
    } else return;
    event.preventDefault();
  });

  const addresses = Object.fromEntries(["start", "end"].map(endpoint => [endpoint, AtlasAddress.bind(endpoint, {
    onChoose: (point, label) => {
      selectEndpoint(endpoint, point, label, true);
      if (state.start && state.end && mobile.matches && !editingRoute()) {
        byId("map").scrollIntoView({block: "start"});
      }
    },
    onEdit: () => {
      const hadEndpoint = Boolean(state[endpoint]);
      state[endpoint] = null;
      state.activeEndpoint = null;
      if (hadEndpoint) calculate(false);
      else {
        byId("clear-route").hidden = !byId("start-address").value && !byId("end-address").value;
        syncMapControls();
      }
    },
  })]));

  byId("zoom-in").addEventListener("click", () => changeZoom(1.47));
  byId("zoom-out").addEventListener("click", () => changeZoom(1 / 1.47));
  function showCityOverview() {
    centerOn(cityBounds, cityOverviewMargin(), {maxScale: minimumZoomScale});
  }
  function recenterMap() {
    cancelViewportStatsDelay();
    showCityOverview();
  }
  function jumpToBorough(borough) {
    cancelViewportStatsDelay();
    viewHasChanged = true;
    centerOn(boroughBounds[borough], Math.min(62, width / 8, height / 8),
      {minScale: boroughStatsScale, maxScale: streetDetailScale * .99});
    if (regionAt([view.x, view.y]) !== borough) {
      [view.x, view.y] = boroughLabels[borough];
    }
  }
  byId("fit").addEventListener("click", recenterMap);
  function cancelPick() {
    state.activeEndpoint = null;
    setStatus("");
    syncMapControls();
  }
  byId("browse").addEventListener("click", cancelPick);
  const dataSources = byId("data-sources");
  const shareDialog = byId("share-view");
  const shareUrl = byId("share-url");
  const shareStatus = byId("share-status");

  function openShare() {
    const borough = view.scale >= boroughStatsScale ? boroughAreas[regionAt([view.x, view.y])] : null;
    shareUrl.value = AtlasMonthURL.shareLink(data.start.slice(0, 7), borough?.slug);
    shareStatus.hidden = true;
    shareDialog.showModal();
    shareUrl.select();
  }

  byId("open-data-sources").addEventListener("click", () => dataSources.showModal());
  byId("open-share").addEventListener("click", openShare);
  byId("copy-share").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(shareUrl.value);
      shareStatus.textContent = t("linkCopied");
    } catch {
      shareUrl.focus();
      shareUrl.select();
      shareStatus.textContent = t("copyHelp");
    }
    shareStatus.hidden = false;
  });
  document.addEventListener("keydown", event => {
    if (dataSources.open || shareDialog.open) return;
    if (event.key === "Escape") {
      if (state.activeEndpoint) cancelPick();
      else if (!byId("map-info").hidden) closeInfo();
      return;
    }
    const key = event.key.toLowerCase();
    if (!["i", "r", "s"].includes(key) || event.defaultPrevented || event.repeat || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey ||
        (event.target instanceof Element && event.target.closest("input, textarea, select, .area-menu, [contenteditable]"))) return;
    if (key === "r") recenterMap();
    else if (key === "s") openShare();
    else dataSources.showModal();
  });
  byId("close-info").addEventListener("click", closeInfo);
  for (const endpoint of ["start", "end"]) {
    byId(`${endpoint}-button`).addEventListener("click", () => {
      if (state.activeEndpoint === endpoint) return cancelPick();
      closeInfo();
      state.activeEndpoint = endpoint;
      sync();
      if (mobile.matches) byId("map").scrollIntoView({block: "start"});
    });
  }
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.addEventListener("click", () => {
      state.mode = button.dataset.mode;
      for (const control of document.querySelectorAll("[data-mode]")) {
        control.setAttribute("aria-pressed", control === button);
      }
      calculate(true);
    });
  }
  byId("clear-route").addEventListener("click", () => {
    setEditing(false);
    state.start = null;
    state.end = null;
    addresses.start.setLabel("");
    addresses.end.setLabel("");
    state.activeEndpoint = null;
    state.category = -1;
    closeInfo();
    calculate(false);
  });
  byId("sample").addEventListener("click", () => {
    viewHasChanged = true;
    setEditing(false);
    state.start = {point: [22297, 18559], label: "Times Square"};
    state.end = {point: [21336, 21481], label: "Washington Square Park"};
    addresses.start.setLabel(state.start.label);
    addresses.end.setLabel(state.end.label);
    state.activeEndpoint = null;
    calculate(true);
    if (mobile.matches) byId("map").scrollIntoView({block: "start"});
  });
  for (const button of document.querySelectorAll("[data-scope]")) {
    button.addEventListener("click", () => {
      state.scope = button.dataset.scope;
      sync();
    });
  }
  byId("reset-filter").addEventListener("click", () => {
    state.category = -1;
    sync();
  });
  byId("radius").addEventListener("change", () => {
    recount();
    sync();
  });
  function editingRoute() {
    return byId("edit-route").getAttribute("aria-expanded") === "true";
  }
  mobile.addEventListener("change", sync);
  function setEditing(editing) {
    byId("edit-route").setAttribute("aria-expanded", editing);
    sidebar.classList.toggle("compact-route", !!state.route && !editing);
    byId("edit-route").textContent = t(editing ? "hideRoute" : "editRoute");
  }
  byId("edit-route").addEventListener("click", () => {
    const editing = !editingRoute();
    setEditing(editing);
    if (!editing) {
      if (state.activeEndpoint) cancelPick();
      byId("map").scrollIntoView({block: "start"});
    }
  });
  byId("expand").addEventListener("click", event => {
    const button = event.currentTarget;
    const expanded = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", expanded);
    button.textContent = t(expanded ? "collapse" : "expand");
  });
  async function changeMonth(month) {
    const reports = await AtlasReports.load(data.stations, month);
    if (reports.categories.length !== data.categories.length || reports.categories.some(({id}, index) =>
      id !== data.categories[index].id)) throw new Error("The report categories changed");

    closeInfo();
    Object.assign(data, reports);
    reportPoints = AtlasPointIndex.create(data.complaints);
    reportStats = AtlasReportStats.create(data, reportPoints);
    fatalComplaints = data.complaints.filter(report => report[3] === fatalComplaintCategory);
    fatalOverviewGroups = null;
    pendingComplaintLayout = null;
    complaintIconLayouts.clear();
    complaintIconsOnScreen = [];
    facilityIconsOnScreen = [];
    recount();
    sync();
  }

  function translateMap() {
    const expand = byId("expand");
    expand.textContent = t(expand.getAttribute("aria-expanded") === "true" ? "collapse" : "expand");
    setEditing(editingRoute());
    setStatus(statusKey);
    for (const endpoint of ["start", "end"]) {
      if (state[endpoint]?.borough !== undefined) addresses[endpoint].setLabel(endpointLabel(state[endpoint]));
    }
    rawKey = "";
    mapInfo.refresh();
    sync();
  }

  AtlasI18n.translate(breakdown);
  AtlasMonthURL.initialize(initialMonth);
  AtlasPeriodNavigation.create(byId("month-navigation"), byId("data-period"), byId("period-status"),
    AtlasReports.months, initialMonth, changeMonth);
  AtlasI18n.onChange(translateMap);
  new ResizeObserver(resize).observe(canvas);
  resize();
  const sharedBorough = AtlasMonthURL.sharedBorough();
  const borough = boroughAreas.find(area => area.slug === sharedBorough);
  if (borough) jumpToBorough(borough.borough);
  translateMap();
})();
