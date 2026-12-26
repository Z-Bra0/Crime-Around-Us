"""Build prefix shards for browser-only address autocomplete from NYC AddressPoint."""

import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from runpy import run_path
from time import sleep
from urllib.error import HTTPError, URLError

from asset_payload import pack_json

ROOT = Path(__file__).resolve().parent
helpers = run_path(str(ROOT / "prepare-data.py"))
MAP_ROOT = helpers["MAP_ROOT"]
query = helpers["query"]
point = helpers["point"]
DATASET = "uf93-f8nk"
PAGE_SIZE = 50000
VALID = "the_geom IS NOT NULL AND house_number IS NOT NULL AND full_street_name IS NOT NULL"


def fetch(**parameters):
    for attempt in range(3):
        try:
            return query(DATASET, **parameters)
        except (URLError, TimeoutError) as error:
            if attempt == 2 or isinstance(error, HTTPError) and error.code < 429:
                raise
            sleep(2 ** attempt)


def page(part):
    borough, offset = part
    rows = fetch(**{"$select": "house_number,full_street_name,zipcode,the_geom",
                    "$where": f"{VALID} AND boroughcode = '{borough}'",
                    "$order": "objectid", "$limit": PAGE_SIZE, "$offset": offset})
    groups = {}
    for row in rows:
        house = row["house_number"].strip().upper()
        prefix = re.match(r"[0-9]{1,2}", house)
        if not prefix:
            continue
        street = " ".join(row["full_street_name"].upper().split())
        groups.setdefault(prefix[0], []).append((house, street, int(borough),
                                                 row.get("zipcode", ""), *point(*row["the_geom"]["coordinates"])))
    return groups


def main():
    counts = fetch(**{"$select": "boroughcode,count(*) as n", "$where": VALID, "$group": "boroughcode"})
    parts = [(row["boroughcode"], offset) for row in counts if row["boroughcode"] in "12345"
             for offset in range(0, int(row["n"]), PAGE_SIZE)]
    groups = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        for result in pool.map(page, parts):
            for prefix, addresses in result.items():
                groups.setdefault(prefix, set()).update(addresses)

    output = MAP_ROOT / "addresses"
    output.mkdir(parents=True, exist_ok=True)
    for prefix, records in groups.items():
        streets = sorted({address[1] for address in records})
        street_ids = {street: i for i, street in enumerate(streets)}
        rows = [[house, street_ids[street], borough, zip_code, x, y]
                for house, street, borough, zip_code, x, y in sorted(records)]
        payload = pack_json([streets, rows])
        (output / f"{prefix}.js").write_text(f'AtlasAddress.register("{prefix}","{payload}");\n', encoding="utf-8")
    print(f"{sum(map(len, groups.values())):,} NYC address points across {len(groups)} local shards")


if __name__ == "__main__":
    main()
