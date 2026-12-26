"""Normalize public police incident records from a local export."""

import argparse
import csv
import json
from datetime import date, datetime
from pathlib import Path

REQUIRED_FIELDS = {"id", "date"}
TEXT_FIELDS = ("offense", "detail", "premise", "area")
COORDINATE_FIELDS = {"latitude", "longitude"}


def field_map(value):
    try:
        fields = json.loads(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError(str(error)) from error
    if not isinstance(fields, dict) or any(
        not isinstance(path, str) or not path.strip() for path in fields.values()
    ):
        raise argparse.ArgumentTypeError("Use a JSON object mapping output fields to source paths")
    if REQUIRED_FIELDS - fields.keys():
        raise argparse.ArgumentTypeError("Map both id and date")
    if fields.keys() - (REQUIRED_FIELDS | set(TEXT_FIELDS) | COORDINATE_FIELDS):
        raise argparse.ArgumentTypeError("The map contains an unsupported output field")
    if len(COORDINATE_FIELDS & fields.keys()) == 1:
        raise argparse.ArgumentTypeError("Map latitude and longitude together")
    return fields


def get_field(value, path):
    if isinstance(value, dict) and path in value:
        return value[path]
    for part in path.split("."):
        if isinstance(value, dict):
            value = value.get(part)
        elif isinstance(value, list) and part.isascii() and part.isdecimal():
            index = int(part)
            value = value[index] if index < len(value) else None
        else:
            return None
    return value


def read_rows(path, records_key):
    with path.open(encoding="utf-8-sig", newline="") as source:
        if path.suffix.lower() == ".csv":
            if records_key:
                raise ValueError("--records-key applies only to JSON or GeoJSON")
            yield from csv.DictReader(source)
            return
        if path.suffix.lower() not in {".json", ".geojson"}:
            raise ValueError("Expected a .csv, .json, or .geojson file")
        payload = json.load(source)
        if records_key:
            payload = get_field(payload, records_key)
        elif isinstance(payload, dict) and payload.get("type") == "FeatureCollection":
            payload = payload.get("features")
        if not isinstance(payload, list):
            raise ValueError("Expected a records array. Use --records-key for a nested array")
        yield from payload


def text_field(value, field):
    if value is None:
        return ""
    if type(value) not in (str, int, float):
        raise ValueError(f"{field} must be a text or numeric value")
    return str(value).strip()


def incident_date(value, date_format):
    if not isinstance(value, str):
        raise ValueError("date must be a string")
    value = value.strip()
    try:
        if date_format:
            return datetime.strptime(value, date_format).date().isoformat()
        if value.endswith("Z"):
            value = value[:-1] + "+00:00"
        return datetime.fromisoformat(value).date().isoformat()
    except ValueError as error:
        raise ValueError("date does not match the expected format") from error


def normalize_record(row, fields, date_format):
    if not isinstance(row, dict):
        raise ValueError("expected a record object")
    values = {name: get_field(row, path) for name, path in fields.items()}
    report_id = text_field(values["id"], "id")
    if not report_id:
        raise ValueError("missing incident ID")
    report = {"id": report_id, "date": incident_date(values["date"], date_format)}
    for field in TEXT_FIELDS:
        value = text_field(values.get(field), field)
        if value:
            report[field] = value

    latitude = values.get("latitude")
    longitude = values.get("longitude")
    if latitude not in (None, "") or longitude not in (None, ""):
        try:
            if isinstance(latitude, bool) or isinstance(longitude, bool):
                raise ValueError
            lat, lon = float(latitude), float(longitude)
        except (TypeError, ValueError, OverflowError) as error:
            raise ValueError("latitude and longitude must both be numeric") from error
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise ValueError("coordinates are outside latitude and longitude bounds")
        report.update(latitude=lat, longitude=lon)
    return report


def normalize(args):
    reports = {}
    duplicate_rows = 0
    source_rows = 0
    for source_rows, row in enumerate(read_rows(args.input, args.records_key), 1):
        try:
            report = normalize_record(row, args.fields, args.date_format)
            if args.month and report["date"][:7] != args.month:
                continue
            report_id = report["id"]
            if report_id in reports:
                if reports[report_id] != report:
                    raise ValueError("conflicting rows share an incident ID")
                duplicate_rows += 1
            else:
                reports[report_id] = report
        except ValueError as error:
            raise ValueError(f"record {source_rows}: {error}") from error
    if not reports:
        raise ValueError("No matching incident records")
    return {
        "agency": args.agency,
        "source": args.source,
        "month": args.month,
        "source_rows": source_rows,
        "duplicate_rows": duplicate_rows,
        "reports": list(reports.values()),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="UTF-8 CSV, JSON, or GeoJSON export")
    parser.add_argument("--agency", required=True, help="Reporting agency")
    parser.add_argument("--source", required=True, help="Dataset URL or release citation")
    parser.add_argument(
        "--fields", type=field_map, required=True,
        help="JSON field map. Required: id, date. Optional: offense, detail, premise, area, "
             "latitude and longitude (WGS84). Use dotted paths for JSON, including list indices",
    )
    parser.add_argument("--records-key", help="Dotted path to a nested JSON records array")
    parser.add_argument("--date-format", help="strptime format for non-ISO incident dates")
    parser.add_argument("--month", metavar="YYYY-MM", help="Keep incidents from this month")
    args = parser.parse_args()
    if args.month is not None:
        try:
            first_day = date.fromisoformat(f"{args.month}-01")
            if first_day.isoformat()[:7] != args.month:
                raise ValueError
        except ValueError:
            parser.error("--month must be in YYYY-MM format")
    try:
        result = normalize(args)
    except (OSError, ValueError, csv.Error) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
