# Repository guidance

- Keep each city's map entry at `map/<city>/index.html` and its bundled data under `data/<city>/`.
- Edit the city's `data-months` manifest or the generator when changing routes. Regenerate the city directory and month pages with `python3 scripts/prepare-month-pages.py`, then run `python3 scripts/prepare-month-pages.py --check`.
- Use the [update-police-reports skill](.agents/skills/update-police-reports/SKILL.md) when importing or refreshing police report data.
