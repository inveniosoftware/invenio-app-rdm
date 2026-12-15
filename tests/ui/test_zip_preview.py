# SPDX-FileCopyrightText: 2026 KTH Royal Institute of Technology.
# SPDX-FileCopyrightText: 2026 Terry
# SPDX-License-Identifier: MIT

"""Tests for ZIP preview validation errors and listing limits."""

import logging
from io import BytesIO
from unittest.mock import MagicMock
from zipfile import ZipFile

import pytest
from flask import g, url_for
from invenio_access.permissions import system_identity
from invenio_records_resources.services.errors import ContainerNotAllowedError
from werkzeug.exceptions import HTTPException

from invenio_app_rdm.records_ui.previewer import previewable_zip
from invenio_app_rdm.records_ui.views.decorators import pass_container_item
from invenio_app_rdm.records_ui.views.records import record_container_item_preview


@pytest.fixture()
def zip_preview(monkeypatch):
    """Mock the listing service for focused rendering and error tests."""
    file = MagicMock(filename="archive.zip")
    file.record.__getitem__.return_value = "record-id"
    file.record._record.is_draft = False
    service = MagicMock()
    monkeypatch.setattr(previewable_zip, "current_rdm_records_service", service)
    return file, service.files.list_container


@pytest.mark.parametrize("truncated", [False, True])
def test_zip_preview_listing(base_app, zip_preview, truncated):
    """Render entries and show the listing-limit warning only when truncated."""
    file, list_container = zip_preview
    list_container.return_value.to_dict.return_value = {
        "entries": [
            {"key": "data.bin", "size": 10, "links": {"content": "/download/data.bin"}}
        ],
        "directories": [],
        "truncated": truncated,
    }
    with base_app.test_request_context():
        html = previewable_zip.preview(file)
    assert "data.bin" in html and "/download/data.bin" in html
    assert "This ZIP file cannot be previewed" not in html
    assert ("The previewer is not showing all the files." in html) is truncated
    assert ('class="ui attached warning message"' in html) is truncated


def test_zip_preview_unexpected_error(base_app, zip_preview):
    """Unexpected failures must not be disguised as validation rejections."""
    file, list_container = zip_preview
    list_container.side_effect = RuntimeError("Storage unavailable")
    with base_app.test_request_context():
        with pytest.raises(RuntimeError, match="Storage unavailable"):
            previewable_zip.preview(file)


def test_zip_preview_container_not_allowed(base_app, zip_preview):
    """A disabled container access renders the rejection panel."""
    file, list_container = zip_preview
    list_container.side_effect = ContainerNotAllowedError("archive.zip")
    with base_app.test_request_context():
        html = previewable_zip.preview(file)
    assert "This ZIP file cannot be previewed" in html


@pytest.mark.parametrize("is_draft", [False, True], ids=["published", "draft"])
@pytest.mark.parametrize("invalid_zip", [False, True], ids=["limit", "non-zip"])
def test_zip_preview_rejection(
    running_app,
    draft_with_file,
    records_service,
    client_with_login,
    is_draft,
    invalid_zip,
    caplog,
):
    """Limit rejections and non-ZIP uploads render a panel and log at INFO."""
    draft = draft_with_file
    content = BytesIO(b"not a ZIP file")
    if not invalid_zip:
        content = BytesIO()
        with ZipFile(content, "w") as archive:
            archive.writestr("data.bin", b"test data")
        content.seek(0)
    files = records_service.draft_files
    files.init_files(system_identity, draft.id, [{"key": "archive.zip"}])
    files.set_file_content(system_identity, draft.id, "archive.zip", content)
    files.commit_file(system_identity, draft.id, "archive.zip")

    if not invalid_zip:
        # Reject a tiny ZIP using the real validator, then restore the config.
        config = running_app.app.config
        original_limit = config["RECORDS_RESOURCES_ZIP_MAX_ENTRIES"]
        try:
            config["RECORDS_RESOURCES_ZIP_MAX_ENTRIES"] = 0
            files.extract_file_metadata(system_identity, draft.id, "archive.zip")
        finally:
            config["RECORDS_RESOURCES_ZIP_MAX_ENTRIES"] = original_limit
    if not is_draft:
        records_service.publish(system_identity, draft.id)

    caplog.clear()
    caplog.set_level(logging.INFO, logger=running_app.app.logger.name)
    response = client_with_login.get(
        url_for(
            "invenio_app_rdm_records.record_file_preview",
            pid_value=draft.id,
            filename="archive.zip",
            preview=int(is_draft),
        )
    )
    html = response.get_data(as_text=True)
    assert response.status_code == 200
    assert "This ZIP file cannot be previewed" in html
    assert "tree list-unstyled" not in html
    logs = [r for r in caplog.records if "ZIP preview rejected" in r.getMessage()]
    assert len(logs) == 1
    assert logs[0].levelno == logging.INFO and logs[0].exc_info is None
    reason = "File is not a zip file" if invalid_zip else "Too many files"
    assert reason not in html
    for detail in (draft.id, "archive.zip", f"draft={is_draft}", reason):
        assert detail in logs[0].getMessage()


def test_container_item_download_unsupported_compression(base_app, monkeypatch):
    """A member with unsupported compression answers 422 instead of a 500."""
    file_service = MagicMock()
    file_service.extract_container_item.side_effect = NotImplementedError(
        "That compression method is not supported"
    )
    registry = MagicMock()
    registry.get.return_value = file_service
    monkeypatch.setattr(
        "invenio_app_rdm.records_ui.views.decorators.current_service_registry",
        registry,
    )

    @pass_container_item()
    def view(container_item=None, **kwargs):
        return container_item

    with base_app.test_request_context():
        g.identity = system_identity
        with pytest.raises(HTTPException) as excinfo:
            view(pid_value="recid", filename="archive.zip", path="data.bin")
    assert excinfo.value.code == 422


def test_container_item_preview_unsupported_compression(base_app, monkeypatch):
    """Preview falls back to the default previewer on unsupported compression."""
    plugin = MagicMock()
    plugin.can_preview.return_value = True
    plugin.preview.side_effect = NotImplementedError(
        "That compression method is not supported"
    )
    previewer = MagicMock()
    previewer.iter_container_item_previewers.side_effect = lambda: iter([plugin])
    default = MagicMock()
    default.preview.return_value = "default-preview"
    monkeypatch.setattr(
        "invenio_app_rdm.records_ui.views.records.current_previewer", previewer
    )
    monkeypatch.setattr(
        "invenio_app_rdm.records_ui.views.records.default_previewer", default
    )

    file_metadata = MagicMock()
    file_metadata.data = {"key": "archive.zip", "size": 10, "bucket_id": "bucket"}
    record = MagicMock()

    view = record_container_item_preview.__wrapped__.__wrapped__
    with base_app.test_request_context():
        result = view(
            pid_value="recid",
            record=record,
            file_metadata=file_metadata,
            filename="archive.zip",
            path="data.bin",
        )
    assert result == "default-preview"


def test_container_item_preview_can_preview_unsupported_compression(
    base_app, monkeypatch
):
    """A previewer whose can_preview cannot open the member falls back."""
    plugin = MagicMock()
    plugin.can_preview.side_effect = NotImplementedError(
        "That compression method is not supported"
    )
    previewer = MagicMock()
    previewer.iter_container_item_previewers.side_effect = lambda: iter([plugin])
    default = MagicMock()
    default.preview.return_value = "default-preview"
    monkeypatch.setattr(
        "invenio_app_rdm.records_ui.views.records.current_previewer", previewer
    )
    monkeypatch.setattr(
        "invenio_app_rdm.records_ui.views.records.default_previewer", default
    )

    file_metadata = MagicMock()
    file_metadata.data = {"key": "archive.zip", "size": 10, "bucket_id": "bucket"}
    record = MagicMock()

    view = record_container_item_preview.__wrapped__.__wrapped__
    with base_app.test_request_context():
        result = view(
            pid_value="recid",
            record=record,
            file_metadata=file_metadata,
            filename="archive.zip",
            path="data.bin",
        )
    assert result == "default-preview"


def test_container_item_view_not_implemented_propagates(base_app, monkeypatch):
    """NotImplementedError from the view itself is not turned into a 422."""
    file_service = MagicMock()
    file_service.extract_container_item.return_value = "item"
    registry = MagicMock()
    registry.get.return_value = file_service
    monkeypatch.setattr(
        "invenio_app_rdm.records_ui.views.decorators.current_service_registry",
        registry,
    )

    @pass_container_item()
    def view(container_item=None, **kwargs):
        raise NotImplementedError("view bug")

    with base_app.test_request_context():
        g.identity = system_identity
        with pytest.raises(NotImplementedError, match="view bug"):
            view(pid_value="recid", filename="archive.zip", path="data.bin")
