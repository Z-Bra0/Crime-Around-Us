# Crime Around Us

Crime Around Us is a static map of publicly reported NYPD complaints across New York City’s five boroughs. Explore a month by borough or neighborhood, filter by complaint category, and share a month or borough map. Counts are based on the incident date and the records available at import time.

## Local preview

Run the preview from the project directory with Python 3.9 or later.

```sh
python3 preview.py
```

Open `http://127.0.0.1:4177/`. The preview serves the month URLs and the fallback to the latest available map.

## Publish on GitHub Pages

Push the project directory contents to the repository root. In **Settings → Pages**, select **Deploy from a branch**, then choose **`main`** and **`/(root)`**. Keep the default Jekyll processing enabled. It resolves the 404 fallback and social preview image to the published site URL.

After deployment, open the site and test a direct month link such as `/nyc/2026/aug`, a borough share link with `?borough=queens`, and an unknown path that should return to the latest available month. For a project site, append these routes to the project URL shown in **Settings → Pages**.

## Data and updates

The map uses [NYPD complaint records from NYC Open Data](https://data.cityofnewyork.us/d/5uac-w243). The **About this project** dialog lists the basemap, address, facility, and transit sources and explains how complaints are counted.

Use the [monthly report update skill](.agents/skills/update-nyc-reports/SKILL.md) to import a month and generate its direct links. Check the generated pages before committing a data update.

```sh
python3 prepare-month-pages.py --check
```

## License

The original project code, documentation, and artwork are available under the [MIT + No Capture License, version 1.1](LICENSE) (`LicenseRef-MITNC-1.1`). External datasets and other third-party material remain subject to their respective terms.
