// Draw the ground, road surfaces and transit lines in world coordinates.
const AtlasBasemap = (() => {
  const baseColors = ["#88a69a", "#809d91", "#8ca79a", "#89a799", "#7d9c89"];

  function bounds(points) {
    const box = {minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity};
    for (const [x, y] of points) {
      box.minX = Math.min(x, box.minX);
      box.maxX = Math.max(x, box.maxX);
      box.minY = Math.min(y, box.minY);
      box.maxY = Math.max(y, box.maxY);
    }
    return box;
  }

  function pathLine(path, points) {
    if (!points.length) return;
    path.moveTo(...points[0]);
    for (let index = 1; index < points.length; index++) path.lineTo(...points[index]);
  }

  function polygonPath(polygons) {
    const path = new Path2D();
    for (const polygon of polygons) {
      for (const ring of polygon) {
        pathLine(path, ring);
        path.closePath();
      }
    }
    return path;
  }

  function isMainRoad(segment) {
    return [2, 3, 4, 9].includes(segment[3]);
  }

  function drawRoadSurfaces(ctx, paths, main) {
    ctx.strokeStyle = main ? "#849284" : "#87998c";
    for (const [meters, path] of paths) {
      ctx.lineWidth = meters + 2;
      ctx.stroke(path);
    }
    ctx.strokeStyle = main ? "#eee2ba" : "#e3e4d2";
    for (const [meters, path] of paths) {
      ctx.lineWidth = meters;
      ctx.stroke(path);
    }
  }

  function create(data, parkGeometry) {
    const boroughPaths = data.names.map(name => polygonPath(data.boroughs[name]));
    const land = new Path2D();
    for (const borough of boroughPaths) land.addPath(borough);
    const parks = polygonPath(parkGeometry);
    const roads = [new Path2D(), new Path2D()];
    const roadCells = new Map();
    const roadCellMeters = 600;
    let cachedRoadView;
    for (const [id, segment] of data.segments.entries()) {
      const line = AtlasRouting.coordinates(segment, data.nodes);
      pathLine(roads[Number(isMainRoad(segment))], line);
      const {minX, minY, maxX, maxY} = bounds(line);
      for (let x = Math.floor(minX / roadCellMeters); x <= Math.floor(maxX / roadCellMeters); x++) {
        for (let y = Math.floor(minY / roadCellMeters); y <= Math.floor(maxY / roadCellMeters); y++) {
          const key = `${x},${y}`;
          if (!roadCells.has(key)) roadCells.set(key, []);
          roadCells.get(key).push(id);
        }
      }
    }
    const rail = new Path2D();
    for (const [from, to, line] of data.transit) {
      if (line) pathLine(rail, [data.stations[from].slice(1), data.stations[to].slice(1)]);
    }

    function visibleRoadSurfaces(northwest, southeast) {
      // Include roads whose centerlines fall just outside the screen but whose pavement is visible.
      const left = Math.floor((northwest[0] - 35) / roadCellMeters);
      const top = Math.floor((northwest[1] - 35) / roadCellMeters);
      const right = Math.floor((southeast[0] + 35) / roadCellMeters);
      const bottom = Math.floor((southeast[1] + 35) / roadCellMeters);
      const key = `${left},${top},${right},${bottom}`;
      if (cachedRoadView?.key === key) return cachedRoadView.groups;
      const groups = [new Map(), new Map()];
      const ids = new Set();
      for (let x = left; x <= right; x++) {
        for (let y = top; y <= bottom; y++) {
          for (const id of roadCells.get(`${x},${y}`) || []) ids.add(id);
        }
      }
      for (const id of ids) {
        const segment = data.segments[id];
        const main = isMainRoad(segment);
        const width = data.roadWidths?.[id] || (segment[2] & 6 ? (main ? 12 : 8) : 3);
        const paths = groups[Number(main)];
        if (!paths.has(width)) paths.set(width, new Path2D());
        pathLine(paths.get(width), AtlasRouting.coordinates(segment, data.nodes));
      }
      cachedRoadView = {key, groups};
      return groups;
    }

    function draw(ctx, {northwest, southeast, scale, detailed, buildings, showRail, onRedraw}) {
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const surfaces = detailed ? visibleRoadSurfaces(northwest, southeast) : null;
      // Decorative coastal bands are drawn under the land, without suggesting water depth.
      const shoreBands = [[1800, "#3a92a4"], [870, "#4da0ad"], [330, "#72adb0"]];
      for (const [meters, color] of shoreBands) {
        ctx.strokeStyle = color;
        ctx.lineWidth = meters;
        ctx.stroke(land);
      }
      ctx.strokeStyle = "#d0c49c";
      ctx.lineWidth = Math.min(120, 3.4 / scale);
      ctx.stroke(land);

      boroughPaths.forEach((path, index) => {
        ctx.fillStyle = buildings ? "#98ac9e" : baseColors[index];
        ctx.fill(path, "evenodd");
      });
      ctx.save();
      ctx.clip(land, "evenodd");
      ctx.fillStyle = "#557e67";
      ctx.fill(parks);
      ctx.strokeStyle = "#729677";
      ctx.lineWidth = .45 / scale;
      ctx.stroke(parks);
      AtlasBuildings.draw(ctx, northwest, southeast, scale, buildings, onRedraw);
      if (surfaces) drawRoadSurfaces(ctx, surfaces[0], false);
      else {
        ctx.strokeStyle = "#b5c6b5";
        ctx.lineWidth = .36 / scale;
        ctx.stroke(roads[0]);
      }
      ctx.restore();

      if (surfaces) drawRoadSurfaces(ctx, surfaces[1], true);
      else {
        ctx.strokeStyle = "#607d72";
        ctx.lineWidth = 1.4 / scale;
        ctx.stroke(roads[1]);
        ctx.strokeStyle = "#e8e1be";
        ctx.lineWidth = .68 / scale;
        ctx.stroke(roads[1]);
      }

      if (showRail) {
        ctx.strokeStyle = "#2759737c";
        ctx.lineWidth = 1.05 / scale;
        ctx.stroke(rail);
      }
    }

    return {boroughPaths, draw};
  }

  return {bounds, pathLine, create};
})();
