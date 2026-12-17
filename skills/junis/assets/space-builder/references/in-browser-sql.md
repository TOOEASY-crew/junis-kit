# SQL inside the page — DuckDB-Wasm

For a page that filters, groups or joins table data (a CSV the viewer picks, a file address in the conversation). It works in the chat preview and on the published page. For a few hundred rows, plain JavaScript arrays are simpler: use this only when SQL helps.

## Starting it

Use exactly this version and start the worker from a `blob:` address (a CDN address in `new Worker(...)` is blocked in this frame):

```js
import * as duckdb from 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.29.0/+esm';

async function openDb() {
  const bundle = await duckdb.selectBundle(duckdb.getJsDelivrBundles());
  const src = URL.createObjectURL(new Blob(['importScripts("' + bundle.mainWorker + '");'], { type: 'text/javascript' }));
  const db = new duckdb.AsyncDuckDB(new duckdb.VoidLogger(), new Worker(src));
  await db.instantiate(bundle.mainModule, bundle.pthreadWorker);
  URL.revokeObjectURL(src);
  return db;
}
```

- The first start takes 4 to 6 seconds (it downloads about 6 MB). Show "Loading…" and start it once, when the page opens or on the first button press. Keep one `db` and one connection (`await db.connect()`).
- It runs on one thread; that is expected here.

## Loading data

- A file the viewer picks: `<input type="file" accept=".csv,.parquet,.json">`, then `await db.registerFileText('data.csv', await file.text())` (for Parquet: `registerFileBuffer('data.parquet', new Uint8Array(await file.arrayBuffer()))`) and `await conn.query("create table t as select * from read_csv_auto('data.csv')")`.
- A file address in the conversation: `fetch(url)` → `text()` → the same `registerFileText`. Never invent an address.

## Reading results

- `const res = await conn.query(sql)`; rows are `res.toArray().map(r => r.toJSON())`.
- Counts come back as `BigInt`, and `sum()` of whole numbers as a typed array (`+` then joins text: `8 + 1` gives `"81"`). Wrap every count and sum with `Number(...)` before arithmetic or `JSON.stringify`.
- Quote values the viewer types with a prepared statement (`await conn.prepare('select * from t where city = ?')` then `.query(value)`), never by pasting them into the SQL text.

## What does not work

- The database lives only in memory and is gone when the page closes. Opening it on `indexedDB` or OPFS throws `SecurityError` in this frame. To keep something, save the small result (not the data) with `localStorage` or `window.junis.storage`.
- `space_check` runs without internet and refuses a page that loads DuckDB. Test it in the chat preview instead, and say so in your answer.
