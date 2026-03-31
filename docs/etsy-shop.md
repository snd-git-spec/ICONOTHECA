# Etsy shop integration (Shop tab)

The `/shop.html` page and `GET /api/shop` serve listings in this order:

1. **Seller CSV export** — If `data/etsy-listings.csv` exists and parses to at least one row, the server uses it and does **not** call the Etsy API. Export from Etsy: **Shop Manager → Settings → Options → Download Data** (or **Your account → Account settings → Download data**), then copy/rename the listings CSV to `data/etsy-listings.csv`. Expected columns include `TITLE`, `DESCRIPTION`, `PRICE`, `CURRENCY_CODE`, `IMAGE1`, etc.
2. **Etsy Open API v3** — If the CSV file is missing or empty, listings come from the API as described below.

Per-listing Etsy URLs are not always present in the CSV export. The Shop page links each card to a **shop search URL** (`?search_query=…` with the listing title) unless you override them. Set `ETSY_SHOP_NAME` so the search URL uses the correct shop slug (default `CREA888ION`).

Optional: **`data/etsy-listing-urls.xls`** — Excel **97–2003** workbook (first sheet, columns **Title** and **URL**). Each row’s title must match the **`TITLE`** cell from `etsy-listings.csv` exactly; the URL is the canonical `https://www.etsy.com/…/listing/…` link. Titles not listed still use the shop search URL. Duplicate CSV titles can share one row. Requires **`npm install`** in the project root so the `xlsx` package can read the file. Legacy **`data/etsy-listing-urls.json`** (`byTitle` object) is still used if present and the `.xls` file is missing.

To regenerate the spreadsheet from an old JSON export: `node scripts/etsy-listing-urls-json-to-xls.js [input.json] [output.xls]`.

## Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `ETSY_KEYSTRING` | Yes | App keystring from the Etsy developer dashboard. |
| `ETSY_SHARED_SECRET` | Strongly recommended | With the keystring, sent as `x-api-key: keystring:secret`. Required for API compliance (Etsy is moving to reject key-only requests). |
| `ETSY_ACCESS_TOKEN` | Yes | OAuth 2.0 bearer token with scopes that allow reading shop listings (e.g. `listings_r`). Tokens expire; use Etsy’s refresh flow. |
| `ETSY_SHOP_ID` | No | Numeric shop id. If unset, the server looks up the shop by name. |
| `ETSY_SHOP_NAME` | No | Shop name (default: `CREA888ION`). Used when `ETSY_SHOP_ID` is not set for API lookup, and for CSV “View on Etsy” search links. |

## Cache

Successful responses are stored in `data/etsy-cache.json` (15-minute TTL by default). If the API fails, the last successful cache is returned when available.

## Local testing

```bash
export ETSY_KEYSTRING="..."
export ETSY_ACCESS_TOKEN="..."
node server.js
# Open http://localhost:8000/shop.html
```

Browser setup: `http://localhost:8000/docs/etsy-shop.html`
