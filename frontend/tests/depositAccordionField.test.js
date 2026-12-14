// SPDX-License-Identifier: MIT
//
// Business rules of the deposit form that decide which optional sections are
// expanded when a draft is opened.
jest.mock("react-invenio-forms", () => ({ AccordionField: () => null }), { virtual: true });

import {
  hasFieldValue,
  isCustomSectionActive,
} from "@js/invenio_app_rdm/deposit/DepositAccordionField";

describe("hasFieldValue", () => {
  it.each([
    [null, false],
    [undefined, false],
    ["", false],
    [[], false],
    [{}, false],
    [[{ title: "" }], false],
    [{ a: { b: null } }, false],
    ["text", true],
    [0, true],
    [false, true],
    [[{ title: "x" }], true],
    [{ a: { b: ["", "v"] } }, true],
  ])("hasFieldValue(%j) === %s", (value, expected) => {
    expect(hasFieldValue(value)).toBe(expected);
  });
});

describe("isCustomSectionActive", () => {
  const section = { fields: [{ field: "qmic:project" }, { field: "qmic:partner" }] };

  it("opens a section that already holds a value", () => {
    const record = { custom_fields: { "qmic:partner": "Partner A" } };
    expect(isCustomSectionActive(section, record, true)).toBe(true);
  });

  it("collapses empty sections when collapsing is enabled", () => {
    expect(isCustomSectionActive(section, { custom_fields: {} }, true)).toBe(false);
  });

  it("keeps empty sections open when collapsing is disabled", () => {
    expect(isCustomSectionActive(section, {}, false)).toBe(true);
  });

  it("respects an explicit section preference", () => {
    expect(isCustomSectionActive({ ...section, active: false }, {}, false)).toBe(false);
    expect(isCustomSectionActive({ ...section, active: true }, {}, true)).toBe(true);
  });
});
