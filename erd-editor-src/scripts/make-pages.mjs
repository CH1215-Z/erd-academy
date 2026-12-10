// Writes the HTML entry pages (run once by "npm run build" before Vite).
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

const page = (title, bodyAttrs, script, inner) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="Free online ERD editor in your browser: tables, crow's-foot relations, domains, SQL import and export.">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
</head>
<body ${bodyAttrs}>
${inner}
<script type="module" src="${script}"></script>
</body>
</html>
`;

const files = {
  'index.html': page('Schemaboard - Online ERD tool', 'class="home"', '/src/home.js', '<main id="main"></main>'),
  'library/index.html': page('Library', 'class="plain-page library-page" data-page="library"', '/src/pages.js', '<main id="main"></main>'),
  'login/index.html': page('log in', 'class="plain-page login-page" data-page="login"', '/src/pages.js', '<main id="main"></main>'),
  'signUp/free/index.html': page('sign up', 'class="plain-page signup-page" data-page="signup"', '/src/pages.js', '<main id="main"></main>'),
  'd/index.html': page('ERD editor', 'class="editor-page"', '/src/editor.js', '<div id="app"></div>'),
  'd/PK2Ae7d4asTRqHpHx/index.html': page('Community - ERD editor', 'class="editor-page"', '/src/editor.js', '<div id="app"></div>'),
  'd/A2soSyPB2aE2CwXWR/index.html': page('Online Shop - ERD editor', 'class="editor-page"', '/src/editor.js', '<div id="app"></div>'),
};

for (const [f, html] of Object.entries(files)) {
  const p = join(root, f);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, html);
}
console.log('pages written');
