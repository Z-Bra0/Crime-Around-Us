"""Prepare NYC's residential NTA boundaries and their interior map labels."""

from pathlib import Path

from runpy import run_path

from asset_payload import pack_json

ROOT = Path(__file__).resolve().parent
helpers = run_path(str(ROOT / "prepare-data.py"))
MAP_ROOT = helpers["MAP_ROOT"]
point = helpers["point"]
query = helpers["query"]


def ring_area(ring):
    return abs(sum(ax * by - bx * ay for (ax, ay), (bx, by) in zip(ring, ring[1:]))) / 2


def interior_label(polygon):
    # Check horizontal slices through the polygon, including holes. Prefer a
    # wide segment near the center so labels stay out of bays and thin tails.
    top = min(y for _, y in polygon[0])
    bottom = max(y for _, y in polygon[0])
    best = None
    for step in range(2, 15):
        y = top + (bottom - top) * step / 16
        crossings = sorted(
            ax + (y - ay) * (bx - ax) / (by - ay)
            for ring in polygon for (ax, ay), (bx, by) in zip(ring, ring[1:])
            if (ay <= y < by) or (by <= y < ay)
        )
        for left, right in zip(crossings[::2], crossings[1::2]):
            score = (right - left) * (1 - abs(step - 8) / 16)
            if best is None or score > best[0]:
                best = score, round((left + right) / 2), round(y)
    if best is None:
        return polygon[0][0]
    return best[1:]


def write_neighborhoods(rows):
    districts = []
    for row in rows:
        coordinates = row["the_geom"]["coordinates"]
        polygons = [[[point(*position) for position in ring] for ring in polygon]
                    for polygon in coordinates]
        main_polygon = max(polygons, key=lambda polygon: ring_area(polygon[0]))
        area = ring_area(main_polygon[0]) - sum(ring_area(ring) for ring in main_polygon[1:])
        districts.append((int(area), [row["ntaname"], *interior_label(main_polygon), polygons]))

    districts.sort(key=lambda entry: (-entry[0], entry[1][0]))
    payload = pack_json([district for _, district in districts])
    MAP_ROOT.mkdir(parents=True, exist_ok=True)
    (MAP_ROOT / "neighborhoods.js").write_text(
        f'const AtlasNeighborhoods=AtlasPayload.decode("{payload}");\n', encoding="utf-8"
    )
    print(f"Generated boundaries and labels for {len(districts)} neighborhoods")


def main():
    rows = query("9nt8-h7nd", **{
        "$select": "ntaname,the_geom",
        "$where": "ntatype = '0' AND the_geom IS NOT NULL",
        "$limit": 300,
    })
    write_neighborhoods(rows)


if __name__ == "__main__":
    main()
