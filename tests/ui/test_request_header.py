# -*- coding: utf-8 -*-
#
# Copyright (C) 2026 CERN.
#
# Invenio App RDM is free software; you can redistribute it and/or modify it
# under the terms of the MIT License; see LICENSE file for more details.

"""Test the header of the request pages."""

import pytest
from flask import get_template_attribute


@pytest.mark.parametrize(
    "macro", ["invitation_request_header", "inclusion_request_header"]
)
@pytest.mark.parametrize(
    "request_data,expected",
    [
        ({}, ""),
        ({"description": None}, ""),
        ({"description": "R&D"}, "R&amp;D"),
        (
            {"description": '<b>a</b> <a href="https://example.org">b</a>'},
            '<b>a</b> <a href="https://example.org">b</a>',
        ),
        ({"description": "<b>a</b><script>b</script>"}, "<b>a</b>b"),
    ],
)
def test_request_header_description(app, macro, request_data, expected):
    """Test that the description keeps only the supported HTML."""
    with app.test_request_context():
        header = get_template_attribute(
            "invenio_requests/macros/request_header.html", macro
        )
        html = header(request={"title": "Test", **request_data})
    assert f'<p class="ui header">{expected}</p>' in html
