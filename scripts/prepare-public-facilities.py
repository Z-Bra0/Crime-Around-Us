"""Prepare the supplemental NYC transit, police, and fire facility markers."""

import csv
import html
import io
import json
import math
import re
import zipfile
from functools import lru_cache
from pathlib import Path, PurePosixPath
from runpy import run_path

from asset_payload import unpack_addresses, unpack_json

helpers = run_path(str(Path(__file__).with_name("prepare-data.py")))
download, point, query = (helpers[key] for key in ("download", "point", "query"))
MAP_ROOT, BOROUGHS = helpers["MAP_ROOT"], helpers["BOROUGHS"]

GTFS = [
    ("https://nycferry.connexionz.net/rtt/public/resource/gtfs.zip", "ferry", "NYC Ferry", "4"),
    ("https://www1.nyc.gov/html/dot/downloads/misc/siferry-gtfs.zip", "ferry", "Staten Island Ferry", "4"),
    ("https://rrgtfsfeeds.s3.amazonaws.com/gtfslirr.zip", "rail", "LIRR", "2"),
    ("https://rrgtfsfeeds.s3.amazonaws.com/gtfsmnr.zip", "rail", "Metro-North", "2"),
]
PRECINCTS = "https://www1.nyc.gov/site/nypd/bureaus/patrol/precincts-landing.page"
BUS_TERMINALS = {
    "PORT AUTHORITY BUS TERMINAL": "Midtown Bus Terminal",
    "GEORGE WASHINGTON BRIDGE BUS TERMINAL": "George Washington Bridge Bus Station",
}
# Official precinct addresses that have different spellings in the city address index.
ADDRESS_ALIASES = {
    "7th Precinct": "19 Pitt Street",
    "104th Precinct": "64-02 Catalpa Avenue",
    "114th Precinct": "34-16 Astoria Boulevard South",
}
# Public facility inventory or NYC Planning Geosearch points for ambiguous index matches.
PRECINCT_POSITIONS = {
    "Central Park Precinct": (-73.965548, 40.782493),
    "28th Precinct": (-73.952574, 40.808810),
    "52nd Precinct": (-73.879648, 40.869081),
    "103rd Precinct": (-73.792637, 40.707081),
}
STREET_WORDS = {
    "STREET": "ST", "AVENUE": "AVE", "AV": "AVE", "ROAD": "RD",
    "BOULEVARD": "BLVD", "PLACE": "PL", "TERRACE": "TER", "PARKWAY": "PKWY",
    "EXPRESSWAY": "EXPY", "WEST": "W", "EAST": "E", "NORTH": "N", "SOUTH": "S",
}

# Anchor service, anchor name, and station names in the same transfer complex.
# Name matching is also restricted to a local radius for names shared across boroughs.
HUBS = [
    ("bus", "Midtown Bus Terminal", {"station": ["42 St-Port Authority Bus Terminal", "Times Sq-42 St"]}),
    ("bus", "George Washington Bridge Bus Station", {"station": ["175 St"]}),
    ("ferry", "Whitehall Ferry Terminal", {"station": ["South Ferry", "Whitehall St-South Ferry"]}),
    ("ferry", "St. George Ferry Terminal", {"station": ["St George"]}),
    ("rail", "Grand Central", {"station": ["Grand Central-42 St"], "rail": ["Grand Central"]}),
    ("rail", "Penn Station", {"station": ["34 St-Penn Station"]}),
    ("rail", "Atlantic Terminal", {"station": ["Atlantic Av-Barclays Ctr"]}),
    ("rail", "Jamaica", {"station": ["Sutphin Blvd-Archer Av-JFK Airport"]}),
    ("rail", "Woodside", {"station": ["61 St-Woodside"]}),
    ("rail", "East New York", {"station": ["Atlantic Av"]}),
]


def inside_city(x, y, boroughs):
    for polygons in boroughs.values():
        for polygon in polygons:
            inside = False
            for ring in polygon:
                for (ax, ay), (bx, by) in zip(ring, ring[1:]):
                    if (ay > y) != (by > y) and x < ax + (bx - ax) * (y - ay) / (by - ay):
                        inside = not inside
            if inside:
                return True
    return False


def gtfs_rows(archive, filename):
    path = next(name for name in archive.namelist() if PurePosixPath(name).name == filename)
    with archive.open(path) as stream:
        return list(csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig")))


def transit_stops(url, kind, service, route_type, boroughs):
    with zipfile.ZipFile(io.BytesIO(download(url))) as archive:
        route_ids = {row["route_id"] for row in gtfs_rows(archive, "routes.txt")
                     if row["route_type"] == route_type}
        trip_ids = {row["trip_id"] for row in gtfs_rows(archive, "trips.txt") if row["route_id"] in route_ids}
        stop_ids = {row["stop_id"] for row in gtfs_rows(archive, "stop_times.txt") if row["trip_id"] in trip_ids}
        stops = gtfs_rows(archive, "stops.txt")
    for stop in stops:
        if stop["stop_id"] not in stop_ids:
            continue
        x, y = point(stop["stop_lon"], stop["stop_lat"])
        if kind == "ferry" or inside_city(x, y, boroughs):
            yield [stop["stop_name"], x, y, kind, service]


def normalize_street(text):
    text = re.sub(r"(\d+)(ST|ND|RD|TH)\b", r"\1", text.upper().replace("'", ""))
    return " ".join(STREET_WORDS.get(word, word) for word in re.findall(r"[A-Z0-9]+", text))


@lru_cache(maxsize=8)
def address_shard(prefix):
    script = (MAP_ROOT / "addresses" / f"{prefix}.js").read_text(encoding="utf-8")
    streets, rows = unpack_addresses(script.split('"', 4)[3])
    return [normalize_street(street) for street in streets], rows


def precinct_location(name, address, borough):
    if name in PRECINCT_POSITIONS:
        return point(*PRECINCT_POSITIONS[name])
    house, street = ADDRESS_ALIASES.get(name, address).split(" ", 1)
    streets, rows = address_shard(re.match(r"\d{1,2}", house)[0])
    street = normalize_street(street)
    locations = {(x, y) for number, street_id, area, _, x, y in rows
                 if number == house and area == borough and streets[street_id] == street}
    if len(locations) != 1:
        raise ValueError(f"Could not uniquely locate {name}: {address}")
    return next(iter(locations))


def police_stations():
    borough = None
    table = download(PRECINCTS).decode("utf-8")
    for row in re.findall(r"<tr[^>]*>(.*?)</tr>", table, re.S):
        region = re.search(r'<th class="subhead"[^>]*>(.*?)</th>', row, re.S)
        if region:
            borough = BOROUGHS.index(region[1].strip()) + 1
        precinct = re.search(r'<td data-label="Precinct"[^>]*><a[^>]*>(.*?)</a></td>', row, re.S)
        address = re.search(r'<td data-label="Address"[^>]*>(.*?)</td>', row, re.S)
        if precinct and address:
            name, street = (html.unescape(value[1].strip()) for value in (precinct, address))
            yield [name, *precinct_location(name, street, borough), "police", street]


def firehouses():
    rows = query("hc8x-tcnd", **{"$limit": 1000})
    for row in rows:
        name = row["facilityname"]
        if name.endswith("Borough Command"):
            continue
        yield [name, *point(row["longitude"], row["latitude"]), "fire", row["facilityaddress"]]


def bus_terminals():
    names = ", ".join(f"'{name}'" for name in BUS_TERMINALS)
    rows = query("t95h-5fsr", **{"$select": "feature_name,the_geom", "$where": f"feature_name IN ({names})"})
    for row in rows:
        yield [BUS_TERMINALS[row["feature_name"]], *point(*row["the_geom"]["coordinates"]),
               "bus", "Port Authority of New York and New Jersey"]


def group_transit(stops, subway):
    stations = [[name, x, y, "station", "MTA"] for name, x, y in subway]
    hubs = []
    absorbed = set()
    for kind, name, members in HUBS:
        candidates = [stop for stop in stops if stop[0] == name and stop[3] == kind]
        if not candidates:
            continue
        anchor = candidates[0]
        _, x, y, _, _ = anchor
        nearby = [row for row in stations + stops if row is not anchor
                  and row[0] in members.get(row[3], ())
                  and math.hypot(row[1] - x, row[2] - y) <= 600]
        if not nearby:
            continue
        absorbed.update(tuple(row[:4]) for row in [anchor, *nearby])
        services = list(dict.fromkeys((row[3], row[0], row[4]) for row in [anchor, *nearby]))
        hubs.append([name, x, y, "hub", services])
    transit = [row for row in stops if tuple(row[:4]) not in absorbed]
    replaced = [row[:3] for row in stations if tuple(row[:4]) in absorbed]
    return hubs + transit, replaced


def main():
    base = unpack_json((MAP_ROOT / "base.js").read_text(encoding="utf-8").split('"', 2)[1])
    stops = [record for feed in GTFS for record in transit_stops(*feed, base["boroughs"])]
    stops.extend(bus_terminals())
    transit, replaced = group_transit(stops, base["stations"])
    police, fire = list(police_stations()), list(firehouses())
    data = json.dumps({"points": transit + police + fire, "replacedSubway": replaced}, ensure_ascii=False,
                      separators=(",", ":"))
    (MAP_ROOT / "additional-facilities.js").write_text(f"const AtlasAdditionalFacilities={data};\n", encoding="utf-8")
    print(f"{len(stops)} transit points before grouping, {len(replaced)} subway markers replaced, "
          f"{len(police)} precincts, {len(fire)} firehouses")


if __name__ == "__main__":
    main()
