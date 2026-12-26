// Aggregate records by scope independently of filters, visible rows, and language.
const AtlasReportStats = (() => {
  function contains(district, x, y) {
    const {minX, minY, maxX, maxY} = district.box;
    if (x < minX || x > maxX || y < minY || y > maxY) return false;

    // Half-open crossings give a point on a shared edge to only one district.
    let inside = false;
    for (const polygon of district.polygons) {
      for (const ring of polygon) {
        for (let i = 0, previous = ring.length - 1; i < ring.length; previous = i++) {
          const [ax, ay] = ring[previous];
          const [bx, by] = ring[i];
          if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
        }
      }
    }
    return inside;
  }

  function create(data, reportPoints) {
    const areaStats = new WeakMap();
    const routeStats = new WeakMap();

    function summarize(reports, include = () => true) {
      const counts = data.categories.map(() => 0);
      const offenses = data.categories.map(() => new Map());
      let total = 0;
      for (const report of reports) {
        if (!include(report)) continue;
        const category = report[3];
        const label = data.offenses[report[7]][0];
        const breakdown = offenses[category];
        counts[category]++;
        breakdown.set(label, (breakdown.get(label) || 0) + 1);
        total++;
      }
      return {counts, offenses, total};
    }

    function forArea(area) {
      if (!areaStats.has(area)) {
        let stats;
        if (area.polygons) {
          const {minX, minY, maxX, maxY} = area.box;
          const candidates = reportPoints.within([minX, minY], [maxX, maxY]);
          stats = summarize(candidates, ([x, y]) => contains(area, x, y));
        } else if (area.borough !== undefined) {
          stats = summarize(data.complaints, report => report[2] === area.borough);
        } else {
          stats = summarize(data.complaints);
        }
        areaStats.set(area, stats);
      }
      return areaStats.get(area);
    }

    function forRoute(ids) {
      if (!routeStats.has(ids)) routeStats.set(ids, summarize(data.complaints, report => ids.has(report[6])));
      return routeStats.get(ids);
    }

    return {forArea, forRoute};
  }

  return {contains, create};
})();
