# Food Price Pulse

A static dashboard for comparing CPI inflation for food at home and food away from home across U.S. metro areas.

## Open

Open `index.html` in a browser. Choose **Load data** and upload a CSV exported from the analysis.

## CSV format

The dashboard accepts either a wide CSV with one row per metro and month:

```csv
date,area,food_at_home,food_away_from_home
```

Or a long CSV with one row per category and month:

```csv
date,area,series,value
```

For long format, `series` should identify the category with wording such as “food at home” or “food away from home.” Dates should be monthly (for example `2024-01-01` or `2024-01`). CPI values should be index levels, not pre-calculated inflation rates. The dashboard calculates year-over-year percentage changes by comparing each month with the same month one year earlier.

A metro column may be called `area`, `metro`, `msa`, or `region`. If omitted, rows are treated as a single area named “All metro areas.”

## Notes

- The average view gives each metro with data for a given month equal weight.
- The gap is calculated as food-away-from-home inflation minus food-at-home inflation, in percentage points.
- Metro comparisons use each metro’s latest matched observation and display up to 20 metros.
- No sample results are included; the dashboard remains empty until a dataset is loaded.
