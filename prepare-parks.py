"""Build the static park shapes used by the NYC basemap."""

import json
from pathlib import Path
from runpy import run_path

ROOT = Path(__file__).resolve().parent
helpers = run_path(str(ROOT / "prepare-data.py"))
MAP_ROOT = helpers["MAP_ROOT"]
query, simplify = helpers["query"], helpers["simplify"]


def main():
    rows = query("enfh-gkve", **{
        "$select": "multipolygon",
        "$where": "acres >= 2 AND multipolygon IS NOT NULL",
        "$limit": 2000,
    })
    shapes = []
    for row in rows:
        geo = row["multipolygon"]
        polygons = [geo["coordinates"]] if geo["type"] == "Polygon" else geo["coordinates"]
        shapes.extend([simplify(ring, 7) for ring in polygon] for polygon in polygons)
    data = json.dumps(shapes, separators=(",", ":"))
    MAP_ROOT.mkdir(parents=True, exist_ok=True)
    (MAP_ROOT / "parks.js").write_text(f"const AtlasParks={data};\n", encoding="utf-8")
    print(f"Prepared {len(shapes)} park polygons")


if __name__ == "__main__":
    main()
