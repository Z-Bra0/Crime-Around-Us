"""Import one month of NYPD complaints and register it in the static map."""

import argparse
import runpy
import sys
from calendar import monthrange
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent
REPORTS = Path("data/nyc/reports")
CITY_ENTRY = Path("map/nyc/index.html")


def install(path, staging):
    target = ROOT / path.relative_to(staging)
    if target.is_file() and target.read_bytes() == path.read_bytes():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    path.replace(target)


def update(first_day, refresh, source, pages):
    start = first_day.isoformat()
    month = start[:7]
    end = (first_day + timedelta(days=monthrange(first_day.year, first_day.month)[1])).isoformat()
    relative_report = REPORTS / month[:4] / f"{month[5:]}.js"
    if (ROOT / relative_report).exists() and not refresh:
        raise SystemExit(f"{month} already exists. Use --refresh to replace it.")

    encoded_map = source.BASE_MAP.read_text(encoding="utf-8").split('"', 2)[1]
    stations = source.unpack_json(encoded_map)["stations"]
    rows = source.get_complaints(start, end)
    if any(not row.get("cmplnt_fr_dt", "").startswith(month + "-") for row in rows):
        raise SystemExit(f"NYC Open Data returned a report outside {month}.")
    complaints, offenses, premises = source.pack_complaints(rows, stations)
    if not complaints:
        raise SystemExit(f"NYC Open Data returned no usable complaints for {month}.")
    data = dict(start=start, end=end, categories=source.CATEGORIES, complaints=complaints,
                offenses=offenses, premises=premises)

    with TemporaryDirectory(prefix=".reports-update-", dir=ROOT) as directory:
        staging = Path(directory)
        index = (ROOT / CITY_ENTRY).read_text(encoding="utf-8")
        manifest = pages["month_manifest"](index)
        existing_months = set(manifest[1].split())
        if month in existing_months and not refresh:
            raise SystemExit(f"{month} already exists. Use --refresh to replace it.")
        staged_report = source.write_month_data(data, stations, staging / REPORTS)
        for existing in existing_months - {month}:
            path = REPORTS / existing[:4] / f"{existing[5:]}.js"
            staged = staging / path
            staged.parent.mkdir(parents=True, exist_ok=True)
            staged.symlink_to(ROOT / path)
        staged_index = staging / CITY_ENTRY
        staged_index.parent.mkdir(parents=True, exist_ok=True)
        months = " ".join(sorted(existing_months | {month}))
        staged_index.write_text(index[:manifest.start(1)] + months + index[manifest.end(1):], encoding="utf-8")
        pages["generate_city_pages"](staging, "nyc")
        pages["generate_city_pages"](staging, "nyc", check=True)

        install(staged_report, staging)
        for path in sorted(staged_index.parent.rglob("index.html")):
            if path != staged_index:
                install(path, staging)
        install(staged_index, staging)

    print(f"{len(complaints):,} complaints for {month} ({len(rows):,} source rows)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("month", metavar="YYYY-MM")
    parser.add_argument("--refresh", action="store_true", help="Replace an existing month")
    args = parser.parse_args()
    try:
        first_day = date.fromisoformat(f"{args.month}-01")
        if first_day == date(9999, 12, 1):
            raise ValueError
    except ValueError:
        parser.error("month must be a valid month in YYYY-MM format")

    # Direct script execution puts scripts/ on the import path, not its parent.
    sys.path.insert(0, str(ROOT))
    from scripts.nyc import basemap
    pages = runpy.run_path(str(SCRIPTS / "prepare-month-pages.py"))
    update(first_day, args.refresh, basemap, pages)


if __name__ == "__main__":
    main()
