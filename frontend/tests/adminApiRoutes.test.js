// SPDX-License-Identifier: MIT
//
// The administration UI talks to the backend only through these REST routes.
// These tests pin the URL contract between frontend and backend.
import { APIRoutes as RecordRoutes } from "@js/invenio_app_rdm/administration/records/api/routes";
import { APIRoutes as UserRoutes } from "@js/invenio_app_rdm/administration/users/api/routes";

describe("administration record routes", () => {
  const record = { id: "abcd-1234", nested: { pid: "xyz" } };

  it("builds record moderation endpoints under /api/records", () => {
    expect(RecordRoutes.delete(record)).toBe("/api/records/abcd-1234/delete");
    expect(RecordRoutes.restore(record)).toBe("/api/records/abcd-1234/restore");
    expect(RecordRoutes.compare(record)).toBe("/api/records/abcd-1234/revisions");
  });

  it("supports a custom id path and revision options", () => {
    expect(RecordRoutes.delete(record, "nested.pid")).toBe("/api/records/xyz/delete");
    expect(RecordRoutes.lastRevision(record, 7)).toBe(
      "/api/records/abcd-1234/revisions/7?include_previous=false"
    );
    expect(RecordRoutes.lastRevision(record, 7, true)).toBe(
      "/api/records/abcd-1234/revisions/7?include_previous=true"
    );
  });
});

describe("administration user routes", () => {
  const user = { id: "42" };

  it.each(["restore", "block", "approve", "activate", "deactivate", "impersonate"])(
    "builds /api/users/<id>/%s",
    (action) => {
      expect(UserRoutes[action](user)).toBe(`/api/users/42/${action}`);
    }
  );
});
