/*
 * SPDX-FileCopyrightText: 2026 CERN.
 * SPDX-License-Identifier: MIT
 */

import { useState } from "react";
import { Dropdown, Modal } from "semantic-ui-react";
import { i18next } from "@translations/invenio_app_rdm/i18next";
import PropTypes from "prop-types";
import Overridable from "react-overridable";
import UserBlockForm from "../administration/users/UserBlockForm";
import { RecordDeletion } from "../components/RecordDeletion";
import { OwnershipTransfer } from "../components/OwnershipTransfer";

const manageMenuItemsDefaultPropRecordDeletion = {};
const manageMenuItemsDefaultPropOwnershipTransfer = {};

/**
 * The items of the record "Manage" dropdown menu.
 *
 * Overridable so that instances can add, remove or reorder menu items
 * without having to replace the whole `ManageButton` or patch the
 * dropdown DOM.
 */
export const ManageMenuItems = ({
  record,
  recordOwnerID = null,
  permissions,
  recordDeletion = manageMenuItemsDefaultPropRecordDeletion,
  recordDeletionOptions,
  ownershipTransfer = manageMenuItemsDefaultPropOwnershipTransfer,
  auditLogsEnabled = false,
}) => {
  const showOwnershipTransfer =
    ownershipTransfer?.enabled && ownershipTransfer?.valid_user;
  const recordStatus = record.deletion_status.status;
  const recordOwner = record?.expanded?.parent?.access?.owned_by;

  return (
    <>
      {showOwnershipTransfer && (
        <>
          <Dropdown.Item>
            <OwnershipTransfer
              record={record}
              ownershipTransfer={ownershipTransfer}
              disabled={!ownershipTransfer["allowed"]}
            />
          </Dropdown.Item>

          {(recordDeletion["valid_user"] || permissions?.can_moderate) && (
            <Dropdown.Divider />
          )}
        </>
      )}
      {recordDeletion["valid_user"] && (
        <>
          <Dropdown.Item>
            <RecordDeletion
              record={record}
              permissions={permissions}
              recordDeletion={recordDeletion}
              options={recordDeletionOptions}
              disabled={!recordDeletion["allowed"]}
            />
          </Dropdown.Item>

          {permissions?.can_moderate && <Dropdown.Divider />}
        </>
      )}
      {permissions?.can_moderate && (
        <>
          <Dropdown.Item
            as="a"
            href={`/administration/records?q=id:${record["id"]}&f=allversions:true&f=status:${recordStatus}`}
            target="_blank"
            key="manage_record"
            text={i18next.t("Manage record")}
          />
          {auditLogsEnabled && (
            <Dropdown.Item
              as="a"
              href={`/administration/audit-logs?q="${record["id"]}" OR "${record["parent"]["id"]}"&sort=newest`}
              target="_blank"
              key="view_audit_logs"
              text={i18next.t("View audit logs")}
            />
          )}
          {recordOwnerID && (
            <>
              <Dropdown.Item
                as="a"
                href={`/administration/users?q=id:${recordOwnerID}`}
                target="_blank"
                key="manage_user"
                text={i18next.t("Manage user")}
              />
              <Dropdown.Divider />
              <BlockUserItem user={recordOwner || { id: recordOwnerID }} />
            </>
          )}
        </>
      )}
    </>
  );
};

ManageMenuItems.propTypes = {
  record: PropTypes.object.isRequired,
  recordOwnerID: PropTypes.string,
  permissions: PropTypes.object.isRequired,
  recordDeletion: PropTypes.object,
  recordDeletionOptions: PropTypes.array,
  ownershipTransfer: PropTypes.object,
  auditLogsEnabled: PropTypes.bool,
};

const BlockUserItem = ({ user }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const handleClose = () => setModalOpen(false);

  return (
    <>
      <Dropdown.Item
        as="a"
        className="error"
        onClick={() => setModalOpen(true)}
        key="block_user"
        text={i18next.t("Block user")}
      />
      <Modal
        open={modalOpen}
        onClose={handleClose}
        role="dialog"
        closeOnDimmerClick={false}
      >
        <Modal.Header as="h2">{i18next.t("Block user")}</Modal.Header>
        {modalOpen && (
          <UserBlockForm
            user={user}
            actionSuccessCallback={handleClose}
            actionCancelCallback={handleClose}
          />
        )}
      </Modal>
    </>
  );
};

BlockUserItem.propTypes = {
  user: PropTypes.object.isRequired,
};

export default Overridable.component(
  "InvenioAppRdm.RecordLandingPage.ManageMenu.items",
  ManageMenuItems
);
