/*
 * SPDX-FileCopyrightText: 2023-2024 CERN.
 * SPDX-FileCopyrightText: 2024 KTH Royal Institute of Technology.
 * SPDX-FileCopyrightText: 2024 Northwestern University.
 * SPDX-FileCopyrightText: 2026 KTH Royal Institute of Technology.
 * SPDX-License-Identifier: MIT
 */

import { BoolFormatter } from "@js/invenio_administration";
import { UserActions } from "../../users/UserActions";
import { RecordActions } from "../RecordActions";
import _truncate from "lodash/truncate";
import PropTypes from "prop-types";
import { Component } from "react";
import { Popup, Table, Button } from "semantic-ui-react";
import { withState } from "react-searchkit";
import { AdminUIRoutes } from "@js/invenio_administration/src/routes";
import { humanReadableBytes, toRelativeTime } from "react-invenio-forms";
import { i18next } from "@translations/invenio_app_rdm/i18next";

class SearchResultItemComponent extends Component {
  refreshAfterAction = () => {
    const { updateQueryState, currentQueryState } = this.props;
    updateQueryState(currentQueryState);
  };

  render() {
    const {
      title,
      resourceName,
      result,
      displayEdit = false,
      displayDelete = false,
      actions,
      idKeyPath,
      listUIEndpoint,
    } = this.props;

    /* TODO needs to be expanded */
    // May be null/undefined if System record
    // TODO: account for that
    // See  https://github.com/inveniosoftware/invenio-app-rdm/issues/2849
    const recordOwner = result?.parent?.access?.owned_by;

    let selfLink = result.links.self_html;
    if (result?.deletion_status?.is_deleted) {
      const url = new URL(selfLink);
      url.searchParams.set("include_deleted", "1");
      selfLink = url.toString();
    }

    return (
      <Table.Row>
        <Table.Cell
          key={`record-title-${result.id}`}
          data-label="Title"
          className="word-break-all"
        >
          <BoolFormatter
            value={result.access.record === "public"}
            color="green"
            icon="unlock"
            tooltip={i18next.t("Public")}
          />
          <BoolFormatter
            value={
              result.access.record === "restricted" ||
              result.access.files === "restricted"
            }
            color="red"
            icon="lock"
            tooltip={i18next.t("Restricted")}
          />
          <a target="_blank" rel="noreferrer noopener" href={selfLink}>
            {_truncate(result.metadata.title || i18next.t("Empty draft title"), {
              length: 100,
            })}
          </a>
          <br />
          <div className="text-muted">
            {i18next.t("{{id}} | version {{version}}", {
              id: result.id,
              version: result.versions.index,
            })}
          </div>
        </Table.Cell>
        <Table.Cell
          key={`record-owner-${result.id}`}
          data-label={i18next.t("Owner")}
          collapsing
          className="word-break-all"
        >
          {recordOwner ? (
            <a href={`/administration/users?q=id:${recordOwner.user}`}>
              {recordOwner.user}
            </a>
          ) : (
            i18next.t("System")
          )}
        </Table.Cell>
        <Table.Cell
          collapsing
          key={`record-created-${result.id}`}
          data-label={i18next.t("Created")}
          className="word-break-all"
        >
          {toRelativeTime(result.created)}
        </Table.Cell>
        <Table.Cell
          collapsing
          key={`record-files-${result.id}`}
          data-label={i18next.t("Files")}
          className="word-break-all"
        >
          {result.files.count} file{result.files.count !== 1 ? "s" : ""}:{" "}
          {humanReadableBytes(result.files.total_bytes, true)}
        </Table.Cell>
        <Table.Cell
          collapsing
          key={`record-stats-${result.id}`}
          data-label={i18next.t("Stats")}
          className="word-break-all"
        >
          <Popup
            content="views | downloads"
            trigger={
              <span>
                {result?.stats?.all_versions?.unique_views ?? 0} |{" "}
                {result?.stats?.all_versions?.unique_downloads ?? 0}
              </span>
            }
          />
        </Table.Cell>

        <Table.Cell collapsing>
          <Button.Group basic widths={5} compact className="margined">
            <RecordActions
              record={result}
              displayQuota={!result.is_published}
              title={title}
              resourceName={resourceName}
              editUrl={AdminUIRoutes.editView(listUIEndpoint, result, idKeyPath)}
              displayEdit={displayEdit}
              displayDelete={displayDelete}
              actions={actions}
              idKeyPath={idKeyPath}
              successCallback={this.refreshAfterAction}
              listUIEndpoint={listUIEndpoint}
            />
            {recordOwner && recordOwner.user && (
              <UserActions
                user={{ id: recordOwner.user }}
                displaySuspend
                displayBlock
                useDropdown
                successCallback={this.refreshAfterAction}
              />
            )}
          </Button.Group>
        </Table.Cell>
      </Table.Row>
    );
  }
}

SearchResultItemComponent.propTypes = {
  result: PropTypes.object.isRequired,
  idKeyPath: PropTypes.string.isRequired,
  updateQueryState: PropTypes.func.isRequired,
  currentQueryState: PropTypes.object.isRequired,
  listUIEndpoint: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  resourceName: PropTypes.string.isRequired,
  displayEdit: PropTypes.bool,
  displayDelete: PropTypes.bool,
  actions: PropTypes.object.isRequired,
};

export const SearchResultItemLayout = withState(SearchResultItemComponent);
