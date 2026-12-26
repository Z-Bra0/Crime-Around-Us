"""Build zoomed-in NYC footprint tiles from the city's open building data."""

import base64
import gzip
import json
import time
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from runpy import run_path
from urllib.error import HTTPError, URLError

ROOT = Path(__file__).resolve().parent
helpers = run_path(str(ROOT / "prepare-data.py"))
point, MAP_ROOT = helpers["point"], helpers["MAP_ROOT"]
SOURCE = "https://data.cityofnewyork.us/resource/5zhs-2jue.json?"
TILE_METERS = 1800
PAGE_SIZE = 30000


def query(**params):
    request = urllib.request.Request(SOURCE + urllib.parse.urlencode(params),
                                     headers={"Accept-Encoding": "gzip", "User-Agent": "NYC-Incident-Atlas-Demo/1.0"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                body = response.read()
                return json.loads(gzip.decompress(body) if response.headers.get("Content-Encoding") == "gzip" else body)
        except (URLError, TimeoutError) as error:
            if attempt == 3 or isinstance(error, HTTPError) and error.code < 429:
                raise
            time.sleep(2 ** attempt)


def ring_path(coordinates):
    ring = []
    for lon, lat in coordinates[:-1]:
        x, y = point(lon, lat)
        current = (x, y)
        if not ring or current != ring[-1]:
            ring.append(current)
    if len(ring) >= 3 and ring[0] == ring[-1]:
        ring.pop()
    cleaned = []
    for index, here in enumerate(ring):
        left = ring[index - 1]
        right = ring[(index + 1) % len(ring)]
        incoming = here[0] - left[0], here[1] - left[1]
        outgoing = right[0] - here[0], right[1] - here[1]
        cross = incoming[0] * outgoing[1] - incoming[1] * outgoing[0]
        dot = incoming[0] * outgoing[0] + incoming[1] * outgoing[1]
        if cross or dot < 0:
            cleaned.append(here)
    return cleaned


def pack_ring(ring, origin_x, origin_y):
    packed = []
    x, y = origin_x, origin_y
    for next_x, next_y in ring:
        packed.extend((next_x - x, next_y - y))
        x, y = next_x, next_y
    return packed


def get_page(offset):
    rows = query(**{"$select": "the_geom", "$where": "the_geom IS NOT NULL", "$order": "objectid",
                    "$limit": PAGE_SIZE, "$offset": offset})
    tiles = defaultdict(bytearray)
    for row in rows:
        polygons = row["the_geom"]["coordinates"]
        for polygon in polygons:
            exterior = ring_path(polygon[0])
            if len(exterior) < 3:
                continue
            interiors = [path for ring in polygon[1:] if len(path := ring_path(ring)) >= 3]
            rings = [exterior, *interiors]
            xs, ys = zip(*exterior)
            for tx in range(min(xs) // TILE_METERS, max(xs) // TILE_METERS + 1):
                for ty in range(min(ys) // TILE_METERS, max(ys) // TILE_METERS + 1):
                    key = (tx, ty)
                    tile = tiles[key]
                    for ring in rings:
                        payload = pack_ring(ring, tx * TILE_METERS, ty * TILE_METERS)
                        tile.extend(json.dumps(payload, separators=(",", ":")).encode("ascii"))
                        tile.append(ord(","))
    return len(rows), tiles


def main():
    count = int(query(**{"$select": "count(*)", "$where": "the_geom IS NOT NULL"})[0]["count"])
    print(f"Downloading {count:,} NYC building records", flush=True)
    tiles = defaultdict(bytearray)
    downloaded = 0
    with ThreadPoolExecutor(max_workers=6) as pool:
        for index, (row_count, chunk) in enumerate(pool.map(get_page, range(0, count, PAGE_SIZE)), 1):
            downloaded += row_count
            for key, data in chunk.items():
                tiles[key].extend(data)
            if index % 5 == 0:
                print(f"Prepared {downloaded:,} records", flush=True)
    if downloaded != count:
        raise RuntimeError(f"Downloaded {downloaded:,} of {count:,} source records")
    output = MAP_ROOT / "buildings"
    output.mkdir(parents=True, exist_ok=True)
    keys = []
    for (tx, ty), data in sorted(tiles.items()):
        key = f"{tx}_{ty}"
        keys.append(key)
        data[-1] = ord("]")
        binary = gzip.compress(b"[" + data, compresslevel=6, mtime=0)
        payload = base64.b64encode(binary).decode("ascii")
        (output / f"{key}.js").write_text(f'AtlasBuildings.register("{key}","{payload}");\n', encoding="utf-8")
    manifest = json.dumps({"meters": TILE_METERS, "keys": keys}, separators=(",", ":"))
    (output / "index.js").write_text(f"const AtlasBuildingTiles={manifest};\n", encoding="utf-8")
    print(f"Wrote {len(keys)} tiles for {downloaded:,} building records", flush=True)


if __name__ == "__main__":
    main()
