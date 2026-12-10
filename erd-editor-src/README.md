# Schemaboard – online ERD editor (static site)

A browser-only ERD editor: tables with logical/physical names and column options
(PK, FK, NN, UQ, AI, default, comment), identifying and non-identifying relations
in seven crow's-foot cardinalities, memos, domains, logical/physical view switch,
zoom and pan, undo/redo, snapshots, SQL DDL export (MySQL, PostgreSQL, Oracle),
SQL import, and automatic saving in the browser (localStorage). No accounts.

## Build

```
npm install
npm run build
```

The finished site is written to `dist/`.

## Run

Serve the `dist/` folder with any static web server, for example:

```
npx serve dist
```

Opening `dist/index.html` straight from the disk will not work, because the pages
use absolute paths such as `/d/A2soSyPB2aE2CwXWR`.

## Pages

- `/` – home page
- `/library` – sample diagrams (and diagrams saved in this browser)
- `/d/A2soSyPB2aE2CwXWR` – the editor with the online shop example
- `/d/PK2Ae7d4asTRqHpHx` – the editor with the community board example
- `/d/?id=<any id>` – any other diagram (new diagrams get a random id)
- `/login`, `/signUp/free` – look like log-in / sign-up pages, but no account is needed

Diagrams live only in the browser that made them; use Export → Backup file (JSON)
to move one to another browser and Import to load it again.
