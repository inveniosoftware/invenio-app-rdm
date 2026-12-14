// SPDX-License-Identifier: MIT
//
// The sources under test live in the Python package
// (invenio_app_rdm/theme/assets/semantic-ui/js). Third-party modules come from
// the asset project assembled by `invenio webpack` (RDM_NODE_MODULES).
const path = require("path");

const SRC =
  process.env.RDM_JS_SRC ||
  path.resolve(__dirname, "../invenio_app_rdm/theme/assets/semantic-ui/js");
const NODE_MODULES =
  process.env.RDM_NODE_MODULES ||
  path.resolve(__dirname, "../.instance/assets/node_modules");

module.exports = {
  rootDir: __dirname,
  testEnvironment: "node",
  testMatch: ["<rootDir>/tests/**/*.test.js"],
  modulePaths: [NODE_MODULES, path.join(__dirname, "node_modules")],
  moduleNameMapper: {
    "^@js/invenio_app_rdm/(.*)$": path.join(SRC, "invenio_app_rdm", "$1"),
  },
  transform: { "\\.[jt]sx?$": ["babel-jest", { configFile: path.join(__dirname, "babel.config.js") }] },
  globals: { RDM_JS_SRC: SRC },
};
