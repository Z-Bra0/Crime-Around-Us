---
name: update-police-reports
description: Import, normalize, or refresh police report data from any jurisdiction or agency. Use for public incident feeds, police report exports, and other police datasets, including monthly updates to the NYC map.
---

# Update police reports

Identify the source, reporting agency, jurisdiction, report type, and requested time range. Prefer the agency's published feed or the user's authorized export. Check the source's field definitions, time zone, date coverage, and pagination before counting records. Distinguish incident dates, filing dates, and publication dates. Preserve the original offense labels and record the dataset or release used.

## Normalize a source

Use `scripts/common/normalize_police_reports.py` for incident records in CSV, JSON, or GeoJSON. Pass the agency, source citation, and a field map using the source's actual column names or dotted JSON paths. Use a source-specific export or extraction step for other input formats. For aggregate tables or narrative reports, preserve their structure and coverage in the requested output. The incident importer requires a stable incident identifier and incident date for each row.

```sh
python3 scripts/common/normalize_police_reports.py reports.csv \
  --agency 'Example Police Department' --source 'Public incident export, March 2026' \
  --fields '{"id":"case_number","date":"occurred_on","offense":"offense_description"}' \
  --month 2026-03 > /tmp/normalized-reports.json
```

Run the script with `--help` for the accepted fields, nested JSON collections, coordinates, and date formats. Review the output count and a sample against the source. Report any coverage gaps, schema changes, or conflicting incident IDs. Include only fields suitable for the requested audience.

## Refresh the NYC map

For an NYPD Complaint Data Current (Year To Date) month going into the existing NYC map, use the NYC adapter. It reads dataset `5uac-w243` and uses the NYC borough, complaint category, and subway references already bundled with the map.

```sh
python3 scripts/update-nyc-reports.py YYYY-MM
python3 scripts/prepare-month-pages.py --check
```

Use `--refresh` when replacing an existing month. If the source lacks usable reports, keep the existing release and report the source gap. Check the new month in the map and at its direct `/map/nyc/YYYY/mmm` URL, compare the visible NYC count to the importer output, and check new offense and premise labels in `i18n/`. The NYC map accepts data through its NYC adapter. Publishing another jurisdiction requires a compatible map, report format, and route configuration.
