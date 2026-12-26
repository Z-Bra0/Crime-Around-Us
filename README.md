# Crime Around Us

Crime Around Us is a static map of publicly reported NYPD complaints across New York City’s five boroughs. Explore a month by borough or neighborhood, filter by complaint category, and share a month or borough map. Counts are based on the incident date and the records available at import time.

## Local preview

Run the preview from the project directory with Python 3.9 or later.

```sh
python3 scripts/preview.py
```

Open `http://127.0.0.1:4177/`. The preview serves the month URLs and the fallback to the latest available map.

## Project layout

- `map/<city>/index.html` is each city's map entry. The root `index.html` opens New York City, and `map/index.html` lists the available cities.
- `style.css` defines the shared styles.
- `assets/js/` contains the browser code, and `i18n/` contains translations and localization code.
- `scripts/` contains the preview server, monthly NYC importer, and page generator.
- `scripts/nyc/` contains the NYC map builders. Run them as modules from the repository root, for example `python3 -m scripts.nyc.buildings`. The other modules are `basemap`, `addresses`, `neighborhoods`, `parks`, and `facilities`.
- `scripts/common/` contains data compression, incident categories, and the local export normalizer. Run `python3 scripts/common/normalize_police_reports.py --help` for import options.
- `data/<city>/` contains that city's map and report data. The generated month links live under `map/<city>/`.
- `_config.yml`, `_includes/`, and `404.html` configure the GitHub Pages output.

## Publish on GitHub Pages

Push the project directory contents to the repository root. In **Settings → Pages**, select **Deploy from a branch**, then choose **`main`** and **`/(root)`**. Keep the default Jekyll processing enabled. It resolves the 404 fallback and social preview image to the published site URL.

After deployment, open the site and test `/map/nyc/2026/aug?borough=queens` and an unknown path that should return to the latest available month. For a project site, append these routes to the project URL shown in **Settings → Pages**.

## Data and updates

The map uses [NYPD complaint records from NYC Open Data](https://data.cityofnewyork.us/d/5uac-w243). The **About this project** dialog lists the basemap, address, facility, and transit sources and explains how complaints are counted.

Use the [police report update skill](.agents/skills/update-police-reports/SKILL.md) to refresh the NYC map or normalize exports from other agencies. To import an NYC month and check its generated links, run the following commands.

```sh
python3 scripts/update-nyc-reports.py YYYY-MM
python3 scripts/prepare-month-pages.py --check
```

## Add another city

Create `map/<city>/index.html` with the city's title, a `data-months` manifest, and references to its own bundled map assets and report files under `data/<city>/`. The shared URL code derives month links from the entry's location. Prepare the city's report adapter and map configuration for its own boundaries, labels, search, and sources. Run `python3 scripts/prepare-month-pages.py` to generate its month links and add it to the city directory.

## License

The original project code, documentation, and artwork are available under the [MIT + No Capture License, version 1.1](LICENSE) (`LicenseRef-MITNC-1.1`). External datasets and other third-party material remain subject to their respective terms.
