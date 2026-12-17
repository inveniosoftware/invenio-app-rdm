/*
 * SPDX-FileCopyrightText: 2023-2026 CERN.
 * SPDX-License-Identifier: MIT
 */

import { Dropdown } from "semantic-ui-react";
import { i18next } from "@translations/invenio_app_rdm/i18next";
import PropTypes from "prop-types";
import ManageMenuItems from "./ManageMenuItems";

const manageButtonDefaultPropRecordDeletion = {};
const manageButtonDefaultPropRecordDeletionOptions = [];
const manageButtonDefaultPropOwnershipTransfer = {};
const manageButtonDefaultPropUiProps = {};
export const ManageButton = ({
  record,
  recordOwnerID = null,
  permissions,
  recordDeletion = manageButtonDefaultPropRecordDeletion,
  recordDeletionOptions = manageButtonDefaultPropRecordDeletionOptions,
  ownershipTransfer = manageButtonDefaultPropOwnershipTransfer,
  uiProps = manageButtonDefaultPropUiProps,
  auditLogsEnabled = false,
}) => {
  const showOwnershipTransfer =
    ownershipTransfer?.enabled && ownershipTransfer?.valid_user;
  if (
    !(
      recordDeletion["valid_user"] ||
      showOwnershipTransfer ||
      permissions?.can_moderate
    )
  ) {
    return null;
  }
  return (
    <Dropdown
      fluid
      text={i18next.t("Manage")}
      icon="cog"
      floating
      labeled
      button
      className="icon text-align-center"
      {...uiProps}
    >
      <Dropdown.Menu>
        <ManageMenuItems
          record={record}
          recordOwnerID={recordOwnerID}
          permissions={permissions}
          recordDeletion={recordDeletion}
          recordDeletionOptions={recordDeletionOptions}
          ownershipTransfer={ownershipTransfer}
          auditLogsEnabled={auditLogsEnabled}
        />
      </Dropdown.Menu>
    </Dropdown>
  );
};

ManageButton.propTypes = {
  record: PropTypes.object.isRequired,
  permissions: PropTypes.object.isRequired,
  recordOwnerID: PropTypes.string,
  recordDeletion: PropTypes.object,
  recordDeletionOptions: PropTypes.array,
  ownershipTransfer: PropTypes.object,
  uiProps: PropTypes.object,
  auditLogsEnabled: PropTypes.bool,
};
