// Static entry pages pass the requested month to the shared map document.
const AtlasMonthURL = (() => {
  const base = new URL(".", document.baseURI);
  const hosted = location.protocol === "http:" || location.protocol === "https:";
  const slugs = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

  function selected(months) {
    const url = new URL(location.href);
    const entryMonth = url.searchParams.get("month");
    if (months.includes(entryMonth)) return entryMonth;
    const match = url.pathname.slice(base.pathname.length).match(/^nyc\/(\d{4})\/([a-z]{3})\/?$/);
    if (match) {
      const number = slugs.indexOf(match[2]) + 1;
      const month = `${match[1]}-${String(number).padStart(2, "0")}`;
      if (months.includes(month)) return month;
    }
    return months.at(-1);
  }

  function monthUrl(month) {
    const [year, number] = month.split("-");
    return new URL(`nyc/${year}/${slugs[Number(number) - 1]}`, base);
  }

  function sharedBorough() {
    return new URLSearchParams(location.search).get("borough");
  }

  function shareLink(month, borough) {
    const url = hosted ? monthUrl(month) : new URL("index.html", base);
    if (!hosted) url.searchParams.set("month", month);
    if (borough) url.searchParams.set("borough", borough);
    return url.href;
  }

  function write(month, replace = false) {
    if (!hosted) return;
    const url = monthUrl(month);
    url.search = location.search;
    url.searchParams.delete("month");
    if (!replace) url.searchParams.delete("borough");
    url.hash = location.hash;
    if (url.href === location.href) return;
    if (replace) history.replaceState(null, "", url);
    else history.pushState(null, "", url);
  }

  function initialize(month) {
    if (!hosted) return;
    const assets = document.createElement("base");
    assets.href = base.href;
    document.head.prepend(assets);
    write(month, true);
  }

  return {selected, sharedBorough, shareLink, write, initialize};
})();
