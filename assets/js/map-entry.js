// Keep share parameters when an entry page loads the city's map document.
const target = new URL(document.getElementById("map-entry").href);
const shared = new URLSearchParams(location.search);
for (const [key, value] of shared) {
  if (!target.searchParams.has(key)) target.searchParams.set(key, value);
}
target.hash = location.hash;
location.replace(target.href);
