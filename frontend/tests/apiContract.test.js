// SPDX-License-Identifier: MIT
//
// Architecture guard: the browser code must reach the backend only through
// relative /api/... URLs (routed by the reverse proxy), never through an
// absolute backend host. External links are limited to known identity sites.
const fs = require("fs");
const path = require("path");

const SRC = path.join(RDM_JS_SRC, "invenio_app_rdm");
const ALLOWED_EXTERNAL_HOSTS = ["orcid.org", "ror.org", "d-nb.info", "github.com", "api.github.com"];

function jsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return jsFiles(full);
    return entry.name.endsWith(".js") ? [full] : [];
  });
}

const files = jsFiles(SRC);

it("finds the frontend sources", () => {
  expect(files.length).toBeGreaterThan(50);
});

it("uses only relative /api URLs to reach the backend", () => {
  const offenders = [];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(/https?:\/\/[^\s"'`]*\/api\//g)) {
      if (!match[0].includes("api.github.com")) offenders.push(`${path.relative(SRC, file)}: ${match[0]}`);
    }
  }
  expect(offenders).toEqual([]);
});

it("links only to allow-listed external hosts", () => {
  const hosts = new Set();
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) hosts.add(match[1].toLowerCase());
  }
  const unexpected = [...hosts].filter((h) => !ALLOWED_EXTERNAL_HOSTS.includes(h));
  expect(unexpected).toEqual([]);
});
