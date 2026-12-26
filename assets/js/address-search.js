// Every autocomplete shard is served alongside the page.
const AtlasAddress = (() => {
  const assetDirectory = document.currentScript.dataset.assetDirectory;
  const boroughs = ["", "Manhattan", "Bronx", "Brooklyn", "Queens", "Staten Island"];
  const aliases = new Map(Object.entries({
    street: "st", avenue: "av", ave: "av", boulevard: "blvd", road: "rd",
    place: "pl", drive: "dr", lane: "ln", court: "ct", parkway: "pkwy",
    terrace: "ter", circle: "cir", highway: "hwy", square: "sq", plaza: "plz",
    west: "w", east: "e", north: "n", south: "s",
  }));
  const shards = new Map();
  const pending = new Map();
  const encoded = new Map();

  function register(prefix, payload) {
    encoded.set(prefix, payload);
  }

  function load(prefix) {
    if (shards.has(prefix)) {
      const shard = shards.get(prefix);
      shards.delete(prefix);
      shards.set(prefix, shard);
      return Promise.resolve(shard);
    }
    if (pending.has(prefix)) return pending.get(prefix);
    const loaded = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = assetDirectory + prefix + ".js?format=columns";
      script.onload = () => {
        script.remove();
        const payload = encoded.get(prefix);
        encoded.delete(prefix);
        if (payload) resolve(AtlasPayload.decode(payload));
        else reject(new Error("Address index unavailable"));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error("Address index unavailable"));
      };
      document.head.append(script);
    }).then(([streets, columns]) => {
      const [houses, ids, boroughIds, zipCodes, xs, ys] = columns;
      // Restore coordinates in place, keeping the columns for binary search.
      const lastX = new Float64Array(streets.length);
      const lastY = new Float64Array(streets.length);
      for (let i = 0; i < houses.length; i++) {
        const id = ids[i];
        xs[i] = lastX[id] += xs[i];
        ys[i] = lastY[id] += ys[i];
      }
      const shard = {streets, normalized: new Map(), houses, ids, boroughIds, zipCodes, xs, ys};
      shards.set(prefix, shard);
      while (shards.size > 8) shards.delete(shards.keys().next().value);
      return shard;
    }).finally(() => pending.delete(prefix));
    pending.set(prefix, loaded);
    return loaded;
  }

  function normalize(value) {
    return value.toLowerCase()
      .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, "$1")
      .replace(/[^a-z0-9]+/g, " ")
      .trim().split(/\s+/).map(word => aliases.get(word) || word).join(" ");
  }

  function readQuery(value) {
    const plain = value.trimStart().toLowerCase()
      .replace(/[–—]/g, "-")
      .replace(/^(\d+)\s*-\s*(?=\d)/, "$1-")
      .replace(/\b(?:new york city|new york|nyc|ny)\b/g, " ");
    const address = plain.match(/^(\d+(?:-\d*)?[a-z]?)(?:\s+|,\s*|$)(.*)$/);
    if (!address) return null;
    let [house, rest] = address.slice(1);
    let borough = 0;
    for (let index = 1; index < boroughs.length; index++) {
      const expression = new RegExp("\\b" + boroughs[index].toLowerCase() + "\\b");
      if (!expression.test(rest)) continue;
      rest = rest.replace(expression, " ");
      borough = index;
      break;
    }
    const zipCode = rest.match(/\b\d{5}\b/)?.[0] || "";
    if (zipCode) rest = rest.replace(zipCode, " ");
    const street = normalize(rest);
    if (house.length === 1 && !street) return null;
    return {house, street, borough, zipCode, prefix: house.match(/^\d{1,2}/)?.[0]};
  }

  function matchStreet(street, typed) {
    if (street.startsWith(typed)) return street === typed ? 0 : 1;
    // Permit omitted direction in queries like "350 34th St".
    if (/^[ewns] /.test(street) && street.slice(2).startsWith(typed)) return 2;
    if (typed === "6 av" && street === "av of the americas") return 2;
    return -1;
  }

  // The build sorts each shard by the original uppercase house number.
  function firstHouseAtOrAfter(houses, house) {
    let lower = 0;
    let upper = houses.length;
    while (lower < upper) {
      const middle = (lower + upper) >>> 1;
      if (houses[middle] < house) lower = middle + 1;
      else upper = middle;
    }
    return lower;
  }

  async function suggest(query) {
    const data = await load(query.prefix);
    const typedHouse = query.house.toUpperCase();
    const matches = [];
    const first = firstHouseAtOrAfter(data.houses, typedHouse);
    for (let index = first; index < data.houses.length; index++) {
      const house = data.houses[index];
      if (!house.startsWith(typedHouse)) break;
      const borough = data.boroughIds[index];
      const zipCode = data.zipCodes[index];
      const id = data.ids[index];
      if (query.borough && borough !== query.borough || query.zipCode && zipCode !== query.zipCode) continue;
      if (!data.normalized.has(id)) data.normalized.set(id, normalize(data.streets[id]));
      const streetRank = matchStreet(data.normalized.get(id), query.street);
      if (streetRank < 0) continue;
      matches.push({name: house + " " + titleCase(data.streets[id]), city: boroughs[borough], zipCode,
        point: [data.xs[index], data.ys[index]], rank: (house === typedHouse ? 0 : 5) + streetRank});
    }
    matches.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name) || a.city.localeCompare(b.city));
    const seen = new Set();
    const unique = [];
    for (const candidate of matches) {
      const key = candidate.name + "|" + candidate.city;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(candidate);
      if (unique.length === 7) break;
    }
    return unique;
  }

  function titleCase(street) {
    return street.replace(/[A-Z]+/g, word => word.length <= 2 && /^[NESW]+$/.test(word)
      ? word : word[0] + word.slice(1).toLowerCase());
  }

  function bind(name, {onChoose, onEdit}) {
    const input = document.getElementById(name + "-address");
    const list = document.getElementById(name + "-suggestions");
    const message = document.getElementById(name + "-address-feedback");
    let items = [];
    let highlighted = -1;
    let version = 0;
    let timer;
    let messageKey;

    function hide() {
      version++;
      clearTimeout(timer);
      items = [];
      highlighted = -1;
      list.hidden = true;
      message.hidden = true;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }

    function showMessage(key) {
      messageKey = key;
      message.textContent = AtlasI18n.t(key);
      message.hidden = false;
    }

    function select(index) {
      const item = items[index];
      if (!item) return;
      setLabel(item.name + ", " + item.city);
      onChoose(item.point, input.value);
    }

    function highlight(index) {
      highlighted = index;
      [...list.children].forEach((option, i) => option.setAttribute("aria-selected", i === index));
      input.setAttribute("aria-activedescendant", list.children[index].id);
      list.children[index].scrollIntoView({block: "nearest"});
    }

    function update() {
      hide();
      const query = readQuery(input.value);
      if (!query) return;
      const issued = version;
      timer = setTimeout(async () => {
        try {
          const results = await suggest(query);
          if (issued !== version) return;
          if (!results.length) {
            showMessage("noAddress");
            return;
          }
          items = results;
          list.replaceChildren(...items.map((item, index) => {
            const option = document.createElement("li");
            option.id = name + "-option-" + index;
            option.role = "option";
            option.setAttribute("aria-selected", "false");
            const primary = document.createElement("span");
            const secondary = document.createElement("small");
            primary.textContent = item.name;
            secondary.textContent = [item.city, item.zipCode].filter(Boolean).join(" · ");
            option.append(primary, secondary);
            option.addEventListener("pointerdown", event => event.preventDefault());
            option.addEventListener("click", () => select(index));
            return option;
          }));
          list.hidden = false;
          input.setAttribute("aria-expanded", "true");
        } catch {
          if (issued === version) showMessage("addressUnavailable");
        }
      }, 100);
    }

    function setLabel(label) {
      hide();
      input.value = label;
    }

    input.addEventListener("input", () => {
      onEdit();
      update();
    });
    input.addEventListener("blur", hide);
    input.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        hide();
      } else if (items.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        const delta = event.key === "ArrowDown" ? 1 : -1;
        highlight(highlighted < 0 ? (delta > 0 ? 0 : items.length - 1)
          : (highlighted + delta + items.length) % items.length);
      } else if (items.length && event.key === "Enter") {
        event.preventDefault();
        select(Math.max(0, highlighted));
      }
    });
    AtlasI18n.onChange(() => {
      if (!message.hidden) showMessage(messageKey);
    });
    return {setLabel};
  }

  return {register, bind};
})();
