// Routing runs on the street and station data shipped with the page.
const AtlasRouting = (() => {
  class Queue {
    items = [];

    push(item, priority) {
      const entry = {item, priority};
      let index = this.items.length;
      this.items.push(entry);
      while (index > 0) {
        const parent = (index - 1) >> 1;
        if (this.items[parent].priority <= priority) break;
        this.items[index] = this.items[parent];
        index = parent;
      }
      this.items[index] = entry;
    }

    pop() {
      const first = this.items[0];
      const last = this.items.pop();
      if (!this.items.length) return first.item;
      let index = 0;
      while (2 * index + 1 < this.items.length) {
        let child = 2 * index + 1;
        const right = child + 1;
        if (right < this.items.length && this.items[right].priority < this.items[child].priority) child = right;
        if (last.priority <= this.items[child].priority) break;
        this.items[index] = this.items[child];
        index = child;
      }
      this.items[index] = last;
      return first.item;
    }
  }

  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

  function makeStreetRouter(nodes, segments) {
    const walking = Array.from(nodes, () => []);
    const driving = Array.from(nodes, () => []);
    const incoming = new Uint8Array(nodes.length);
    const bucketSize = 300;
    const nodeBuckets = new Map();

    for (const [id, segment] of segments.entries()) {
      const [from, to, mask] = segment;
      const length = pathLength(coordinates(segment, nodes));
      if (mask & 1) {
        walking[from].push([to, length, id]);
        walking[to].push([from, length, ~id]);
      }
      if (mask & 2) {
        driving[from].push([to, length, id]);
        incoming[to] = 1;
      }
      if (mask & 4) {
        driving[to].push([from, length, ~id]);
        incoming[from] = 1;
      }
    }

    nodes.forEach(([x, y], id) => {
      const key = `${Math.floor(x / bucketSize)},${Math.floor(y / bucketSize)}`;
      if (!nodeBuckets.has(key)) nodeBuckets.set(key, []);
      nodeBuckets.get(key).push(id);
    });

    function nearby(point, available) {
      const cx = Math.floor(point[0] / bucketSize);
      const cy = Math.floor(point[1] / bucketSize);
      const candidates = [];
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const id of nodeBuckets.get(`${cx + dx},${cy + dy}`) || []) {
            if (!available(id)) continue;
            const gap = distance(point, nodes[id]);
            if (gap < 220) candidates.push([id, gap]);
          }
        }
      }
      return candidates.sort((a, b) => a[1] - b[1]).slice(0, 4);
    }

    return (start, end, mode) => {
      const graph = mode === "drive" ? driving : walking;
      const starts = nearby(start, id => graph[id].length);
      const ends = new Map(nearby(end, id => mode === "drive" ? incoming[id] : graph[id].length));
      if (!starts.length || !ends.size) return null;

      const best = new Float64Array(nodes.length).fill(Infinity);
      const parent = new Int32Array(nodes.length).fill(-1);
      const via = new Int32Array(nodes.length);
      const queue = new Queue();
      for (const [id, gap] of starts) {
        // Discourage a long straight-line snap that would cut across a block.
        best[id] = gap * 3;
        queue.push([id, best[id]], best[id] + distance(nodes[id], end));
      }
      let destination = -1;
      let total = Infinity;
      while (queue.items.length) {
        const [id, cost] = queue.pop();
        if (cost !== best[id]) continue;
        if (cost + distance(nodes[id], end) > total) break;
        if (ends.has(id) && cost + ends.get(id) * 3 < total) {
          destination = id;
          total = cost + ends.get(id) * 3;
        }
        for (const [next, length, edge] of graph[id]) {
          if (cost + length >= best[next]) continue;
          best[next] = cost + length;
          parent[next] = id;
          via[next] = edge;
          queue.push([next, best[next]], best[next] + distance(nodes[next], end));
        }
      }
      if (destination < 0) return null;

      const edges = [];
      let head = destination;
      while (parent[head] !== -1) {
        edges.push(via[head]);
        head = parent[head];
      }
      const path = [start, nodes[head]];
      for (const edge of edges.reverse()) {
        const shape = coordinates(segments[edge >= 0 ? edge : ~edge], nodes);
        path.push(...(edge < 0 ? shape.reverse() : shape).slice(1));
      }
      path.push(end);
      return path;
    };
  }

  function coordinates(segment, nodes) {
    const line = [nodes[segment[0]]];
    for (let index = 4; index < segment.length; index += 2) line.push(segment.slice(index, index + 2));
    line.push(nodes[segment[1]]);
    return line;
  }

  function makeSubwayRouter(stations, links, streetRoute) {
    const graph = Array.from(stations, () => []);
    const point = id => stations[id].slice(1);
    for (const [start, end, line] of links) graph[start].push([end, line]);

    function stationsNear(location, outgoing) {
      return stations.map((_, id) => [id, distance(location, point(id))])
        .filter(([, gap]) => gap < 1700)
        .sort((a, b) => a[1] - b[1]).slice(0, 8)
        .map(([id]) => [id, outgoing
          ? streetRoute(location, point(id), "walk")
          : streetRoute(point(id), location, "walk")])
        .filter(([, path]) => path);
    }

    return (start, end) => {
      const starts = stationsNear(start, true);
      const ends = new Map(stationsNear(end, false));
      const queue = new Queue();
      const best = new Map();
      const key = node => `${node.id}/${node.line}/${node.hasRide}`;
      for (const [id, path] of starts) {
        const node = {id, line: "", hasRide: false, path, cost: pathLength(path), from: null};
        best.set(key(node), node.cost);
        queue.push(node, node.cost);
      }
      let finish = null;
      let total = Infinity;
      while (queue.items.length) {
        const node = queue.pop();
        if (node.cost > total) break;
        if (node.cost !== best.get(key(node))) continue;
        if (node.hasRide && ends.has(node.id)) {
          const cost = node.cost + pathLength(ends.get(node.id));
          if (cost < total) {
            finish = node;
            total = cost;
          }
        }
        for (const [id, edgeLine] of graph[node.id]) {
          const line = edgeLine || node.line;
          const changes = edgeLine && node.line && edgeLine !== node.line;
          const gap = edgeLine ? 180 : 260;
          const next = {id, edgeLine, line, hasRide: node.hasRide || Boolean(edgeLine),
            from: node, cost: node.cost + gap + (changes ? 1200 : 0)};
          if (next.cost >= (best.get(key(next)) ?? Infinity)) continue;
          best.set(key(next), next.cost);
          queue.push(next, next.cost);
        }
      }
      if (!finish) return null;
      const transit = [];
      const lines = new Set();
      let cursor = finish;
      while (cursor.from) {
        transit.push(cursor.id);
        if (cursor.edgeLine) lines.add(cursor.edgeLine);
        cursor = cursor.from;
      }
      const stationIds = [cursor.id, ...transit.reverse()];
      return {surface: [cursor.path, ends.get(finish.id)], underground: stationIds.map(point),
        stationIds, lines: [...lines].reverse(), boarding: stations[cursor.id][0], leaving: stations[finish.id][0]};
    };
  }

  function pathLength(path) {
    return path.slice(1).reduce((length, point, index) => length + distance(point, path[index]), 0);
  }

  function complaintIds(route, complaints, radius) {
    const stationIds = new Set(route.stationIds || []);
    const cellSize = 250;
    const cells = new Map();

    for (const line of route.surface) {
      for (let index = 1; index < line.length; index++) {
        const a = line[index - 1];
        const b = line[index];
        const west = Math.floor((Math.min(a[0], b[0]) - radius) / cellSize);
        const east = Math.floor((Math.max(a[0], b[0]) + radius) / cellSize);
        const north = Math.floor((Math.min(a[1], b[1]) - radius) / cellSize);
        const south = Math.floor((Math.max(a[1], b[1]) + radius) / cellSize);
        for (let x = west; x <= east; x++) {
          for (let y = north; y <= south; y++) {
            const key = `${x},${y}`;
            if (!cells.has(key)) cells.set(key, []);
            cells.get(key).push([a, b]);
          }
        }
      }
    }

    const ids = new Set();
    const limit = radius * radius;
    for (const [x, y, , , , station, id] of complaints) {
      if (station >= 0 && stationIds.has(station)) {
        ids.add(id);
      } else if (station === -1) {
        const nearby = cells.get(`${Math.floor(x / cellSize)},${Math.floor(y / cellSize)}`);
        if (nearby?.some(([a, b]) => segmentDistanceSquared(x, y, a, b) <= limit)) ids.add(id);
      }
    }
    return ids;
  }

  function segmentDistanceSquared(x, y, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const squaredLength = dx * dx + dy * dy;
    const fraction = squaredLength ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / squaredLength)) : 0;
    return (x - a[0] - fraction * dx) ** 2 + (y - a[1] - fraction * dy) ** 2;
  }

  return {makeStreetRouter, makeSubwayRouter, coordinates, complaintIds};
})();
