"""Build the static demo data from NYC Open Data and MTA GTFS (Python standard library)."""

import argparse
import csv
import io
import json
import math
import re
import urllib.parse
import urllib.request
import zipfile
from calendar import monthrange
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

from scripts.common.asset_payload import pack_json, unpack_json
from scripts.common.incident_categories import CATEGORIES, complaint_category

ROOT = Path(__file__).resolve().parents[2]
CITY_ROOT = ROOT / "data" / "nyc"
MAP_ROOT = CITY_ROOT / "map"
BASE_MAP = MAP_ROOT / "base.js"
DEFAULT_MONTH = "2026-09"
BOROUGHS = ["Manhattan", "Bronx", "Brooklyn", "Queens", "Staten Island"]


def download(url):
    request = urllib.request.Request(url, headers={"User-Agent": "NYC-Incident-Atlas-Demo/1.0"})
    with urllib.request.urlopen(request, timeout=90) as response:
        return response.read()


def query(dataset, **parameters):
    url = f"https://data.cityofnewyork.us/resource/{dataset}.json?"
    return json.loads(download(url + urllib.parse.urlencode(parameters)))


def pages(dataset, select, where, order=":id"):
    size = 15000
    output = []
    while True:
        batch = query(dataset, **{"$select": select, "$where": where, "$order": order,
                                  "$limit": size, "$offset": len(output)})
        output.extend(batch)
        if len(batch) < size:
            return output


def point(lon, lat):
    # Local equirectangular coordinates in approximate meters, with north up on the canvas.
    return [round((float(lon) + 74.25) * 84300), round((40.925 - float(lat)) * 111130)]


def simplify(coordinates, minimum=0):
    points = [point(*position) for position in coordinates]
    output = [points[0]]
    for current in points[1:-1]:
        if math.dist(current, output[-1]) > minimum:
            output.append(current)
    if points[-1] != output[-1] or len(output) == 1:
        output.append(points[-1])
    return output


def get_boroughs():
    rows = query("gthc-hcne", **{"$select": "boroname,the_geom", "$limit": 5})
    return {row["boroname"]: [[simplify(ring, 24) for ring in polygon]
                              for polygon in row["the_geom"]["coordinates"]]
            for row in rows}


def get_roads():
    rows = pages("inkn-q76z", "the_geom,rw_type,trafdir,from_level_code,to_level_code,streetwidth",
                 "status = '2' AND the_geom IS NOT NULL AND rw_type IN ('1','2','3','4','6','8','9','10','13','14')")
    nodes, edges, widths, ids = [], [], [], {}

    def node(location, level):
        key = (*location, level or "13")
        if key not in ids:
            ids[key] = len(nodes)
            nodes.append(location)
        return ids[key]

    for row in rows:
        kind = row["rw_type"]
        direction = row.get("trafdir")
        walk = kind in {"1", "6", "8", "14"} or (kind == "3" and direction == "NV")
        car = direction in {"FT", "TF", "TW"}
        if not walk and not car:
            continue
        mask = int(walk) | (2 if car and direction in {"FT", "TW"} else 0) | (4 if car and direction in {"TF", "TW"} else 0)
        meters = float(row.get("streetwidth") or 0) * 0.3048
        width = round(meters) if 1 <= meters <= 65 else 0
        for line in row["the_geom"]["coordinates"]:
            shape = simplify(line, 5)
            start = node(shape[0], row.get("from_level_code"))
            end = node(shape[-1], row.get("to_level_code"))
            if start != end:
                edges.append([start, end, mask, int(kind), *[axis for p in shape[1:-1] for axis in p]])
                widths.append(width)
    return nodes, edges, widths


def get_subway():
    raw = download("https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        def rows(name):
            return csv.DictReader(io.TextIOWrapper(archive.open(name), encoding="utf-8-sig"))

        stops = list(rows("stops.txt"))
        stations = [[r["stop_name"], *point(r["stop_lon"], r["stop_lat"])]
                    for r in stops if r["location_type"] == "1"]
        station_ids = {r["stop_id"]: i for i, r in enumerate(r for r in stops if r["location_type"] == "1")}
        parent = {r["stop_id"]: r["parent_station"] or r["stop_id"] for r in stops}
        trip_routes = {r["trip_id"]: r["route_id"] for r in rows("trips.txt")}
        links, previous = set(), {}
        for stop in rows("stop_times.txt"):
            trip = stop["trip_id"]
            station = station_ids.get(parent.get(stop["stop_id"]))
            sequence = int(stop["stop_sequence"])
            if station is None or trip not in trip_routes:
                continue
            before = previous.get(trip)
            if before and before[0] < sequence and before[1] != station:
                links.add((before[1], station, trip_routes[trip]))
            previous[trip] = (sequence, station)
        transfers = set()
        for row in rows("transfers.txt"):
            if row["transfer_type"] == "3":
                continue
            start = station_ids.get(parent.get(row["from_stop_id"]))
            end = station_ids.get(parent.get(row["to_stop_id"]))
            if start is not None and end is not None and start != end:
                transfers.add((start, end, ""))
    return stations, sorted(links | transfers)


def get_complaints(start, end):
    select = "cmplnt_num,cmplnt_fr_dt,cmplnt_fr_tm,rpt_dt,ofns_desc,pd_desc,boro_nm,latitude,longitude,prem_typ_desc,station_name"
    where = (f"cmplnt_fr_dt >= '{start}' AND cmplnt_fr_dt < '{end}' "
             "AND latitude BETWEEN 40.47 AND 40.93 AND longitude BETWEEN -74.27 AND -73.68")
    return pages("5uac-w243", select, where, "cmplnt_num")


def get_facilities():
    where = ("latitude IS NOT NULL AND longitude IS NOT NULL AND "
             "(upper(factype) like '%SCHOOL%' OR upper(factype) like '%HOSPITAL%' "
             "OR upper(factype) like '%CORRECTION%' OR upper(factype) like '%DETENTION%')")
    rows = pages("ji82-xba5", "facname,factype,latitude,longitude", where)
    output = set()
    for row in rows:
        label = row["factype"].upper()
        if "PRESCHOOL" in label or "AFTER SCHOOL" in label or "AFTERSCHOOL" in label:
            continue
        kind = "hospital" if "HOSPITAL" in label else "custody" if (
            "CORRECTION" in label or "DETENTION" in label) else "school"
        output.add((row["facname"].title(), *point(row["longitude"], row["latitude"]), kind))
    return sorted(output)


def station_words(name):
    return set(re.findall(r"[A-Z0-9]+", name.upper().replace("STREET", "ST").replace("AVENUE", "AV")))


def pack_complaints(rows, stations):
    names = [station_words(station[0]) for station in stations]
    offenses, premises, reports, seen = {}, {}, [], set()
    for row in rows:
        report_id = row["cmplnt_num"]
        borough = row.get("boro_nm", "").title()
        if report_id in seen or borough not in BOROUGHS:
            continue
        seen.add(report_id)
        x, y = point(row["longitude"], row["latitude"])
        offense = row.get("ofns_desc") or "UNKNOWN"
        detail = row.get("pd_desc") or ""
        premise = row.get("prem_typ_desc") or ""
        station_name = row.get("station_name", "").strip()
        if station_name.lower() in {"(null)", "null", "unknown", "n/a"}:
            station_name = ""
        station_id = -1
        if station_name or "SUBWAY" in premise.upper():
            station_id = -2
            tokens = station_words(station_name)
            candidates = [(math.hypot(x - sx, y - sy), i)
                          for i, (_, sx, sy) in enumerate(stations)
                          if tokens & names[i] and math.hypot(x - sx, y - sy) <= 270]
            if candidates:
                station_id = min(candidates)[1]
        reports.append([x, y, BOROUGHS.index(borough), complaint_category(offense, detail),
                        int(row["cmplnt_fr_dt"][8:10]), station_id, report_id,
                        offenses.setdefault((offense, detail), len(offenses)),
                        premises.setdefault(premise, len(premises)),
                        row.get("cmplnt_fr_tm", "")[:5], row.get("rpt_dt", "")[:10]])
    return reports, list(offenses), list(premises)


def write_payload(path, name, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f'window.{name}=AtlasPayload.decode("{pack_json(payload)}");\n', encoding="utf-8")


def write_month_data(report_data, stations, reports_root=CITY_ROOT / "reports"):
    year, month, _ = report_data["start"].split("-")
    station_ids = {report[5] for report in report_data["complaints"] if report[5] >= 0}
    # Month files retain the station references they were built against.
    references = {index: stations[index] for index in sorted(station_ids)}
    path = reports_root / year / f"{month}.js"
    payload = pack_json({**report_data, "stationReferences": references})
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f'AtlasReports.register("{year}-{month}","{payload}");\n', encoding="utf-8")
    return path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--month", default=DEFAULT_MONTH, metavar="YYYY-MM")
    parser.add_argument("--reports-only", action="store_true", help="Reuse the existing NYC map and station data")
    args = parser.parse_args()
    try:
        first_day = date.fromisoformat(f"{args.month}-01")
        next_month = first_day + timedelta(days=monthrange(first_day.year, first_day.month)[1])
    except (ValueError, OverflowError):
        parser.error("--month must be a valid month in YYYY-MM format")
    start, end = first_day.isoformat(), next_month.isoformat()

    if args.reports_only:
        if not BASE_MAP.is_file():
            parser.error("Run without --reports-only to create the NYC map first")
        encoded = BASE_MAP.read_text(encoding="utf-8").split('"', 2)[1]
        stations = unpack_json(encoded)["stations"]
        rows = get_complaints(start, end)
    else:
        stations, rows = build_city_map(start, end)
    complaints, offenses, premises = pack_complaints(rows, stations)
    write_month_data(dict(start=start, end=end, categories=CATEGORIES, complaints=complaints,
                          offenses=offenses, premises=premises), stations)
    print(f"{len(complaints):,} complaints for {args.month}")


def build_city_map(start, end):
    tasks = {
        "boroughs": get_boroughs, "roads": get_roads, "subway": get_subway,
        "complaints": lambda: get_complaints(start, end), "facilities": get_facilities,
    }
    with ThreadPoolExecutor(max_workers=len(tasks)) as pool:
        pending = {key: pool.submit(operation) for key, operation in tasks.items()}
        inputs = {key: work.result() for key, work in pending.items()}

    stations, transit = inputs["subway"]
    roads, segments, road_widths = inputs["roads"]
    data = dict(names=BOROUGHS,
                boroughs=inputs["boroughs"], stations=stations, transit=transit,
                nodes=roads, segments=segments, roadWidths=road_widths, facilities=inputs["facilities"])
    write_payload(BASE_MAP, "AtlasCityMap", data)
    print(f"{len(segments):,} streets, {len(stations):,} stations, {len(inputs['facilities']):,} facilities")
    return stations, inputs["complaints"]


if __name__ == "__main__":
    main()
