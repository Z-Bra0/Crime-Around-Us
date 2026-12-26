// Month files are classic scripts so month switching also works from disk.
const AtlasReports = (() => {
  const script = document.currentScript;
  const months = Object.freeze(script.dataset.months.trim().split(/\s+/).sort());
  const directory = new URL(script.dataset.assetDirectory, document.baseURI);
  const payloads = new Map();

  function register(month, encoded) {
    payloads.set(month, encoded);
  }

  function loadMonth(month) {
    const [year, number] = month.split("-");
    return new Promise((resolve, reject) => {
      const element = document.createElement("script");
      element.src = new URL(`${year}/${number}.js?v=range`, directory).href;
      element.onload = () => {
        element.remove();
        const encoded = payloads.get(month);
        payloads.delete(month);
        if (encoded) resolve(AtlasPayload.decode(encoded));
        else reject(new Error(`Missing reports for ${month}`));
      };
      element.onerror = () => {
        element.remove();
        reject(new Error(`Could not load reports for ${month}`));
      };
      document.head.append(element);
    });
  }

  async function load(stations, month) {
    if (!months.includes(month)) throw new Error(`Unavailable report month ${month}`);
    const {stationReferences, ...reports} = await loadMonth(month);
    if (reports.start !== month + "-01") throw new Error("Unexpected report month");

    const stationKeys = stations.map(station => JSON.stringify(station));
    const stationIds = new Map(stationKeys.map((key, index) => [key, index]));
    const currentStations = new Map(Object.entries(stationReferences).map(([index, station]) => {
      const previous = Number(index);
      const key = JSON.stringify(station);
      return [previous, stationKeys[previous] === key ? previous : stationIds.get(key)];
    }));
    const dates = Array.from({length: 31}, (_, day) => `${month}-${String(day + 1).padStart(2, "0")}`);
    for (const report of reports.complaints) {
      report[4] = dates[report[4] - 1];
      if (report[5] >= 0) report[5] = currentStations.get(report[5]) ?? -2;
    }
    return reports;
  }

  return {register, load, months};
})();
