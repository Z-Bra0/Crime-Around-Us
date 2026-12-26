---
name: update-nyc-reports
description: Import or refresh a month of NYPD complaint records for Crime Around Us. Use when adding NYC Open Data report months, refreshing an existing month, or verifying the matching static month routes.
---

# Update NYC reports

From the `crime-around-us` directory, run the importer with the requested incident month in `YYYY-MM` format:

```sh
python3 .agents/skills/update-nyc-reports/scripts/update_reports.py YYYY-MM
```

Use `--refresh` if the user requested replacement of an existing month. For multiple months, run the importer for each and report the outcome for each month.

The importer fetches the NYPD Complaint Data Current (Year To Date) dataset (`5uac-w243`) from NYC Open Data. It selects by incident date, reuses the existing category rules and subway station references, and stages the report asset, month manifest, and direct links. If the source has no usable reports for the month, report that result and leave the previous release available. Counts reflect the records returned when the import ran. A nonempty result does not establish complete coverage.

After an import, run `python3 prepare-month-pages.py --check`. Open the new month from the map and by its direct `/nyc/YYYY/mmm` link in the local preview. Verify the visible NYC count against the importer output and check newly encountered offense and premise labels against `i18n/`. Report the month, imported count, and any remaining coverage or translation gaps.
