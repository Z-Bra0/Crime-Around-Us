// Read-only grid for points whose first two fields are world coordinates.
const AtlasPointIndex = (() => {
  const cellSize = 1500;

  function create(points) {
    let cells;

    function within(northwest, southeast, ordered = false) {
      if (!cells) {
        cells = new Map();
        points.forEach(([x, y], index) => {
          const key = cellKey(Math.floor(x / cellSize), Math.floor(y / cellSize));
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(index);
        });
      }
      const [left, top] = northwest;
      const [right, bottom] = southeast;
      const matches = [];
      for (let x = Math.floor(left / cellSize); x <= Math.floor(right / cellSize); x++) {
        for (let y = Math.floor(top / cellSize); y <= Math.floor(bottom / cellSize); y++) {
          const cell = cells.get(cellKey(x, y));
          if (!cell) continue;
          for (const index of cell) {
            const [px, py] = points[index];
            if (px >= left && px <= right && py >= top && py <= bottom) matches.push(index);
          }
        }
      }
      // Marker placement and hit ties depend on original order.
      if (ordered) matches.sort((a, b) => a - b);
      return matches.map(index => points[index]);
    }

    return {within};
  }

  function cellKey(x, y) {
    return `${x},${y}`;
  }

  return {create};
})();
