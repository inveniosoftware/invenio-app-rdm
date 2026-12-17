/*
 * SPDX-FileCopyrightText: 2026 CERN.
 * SPDX-License-Identifier: MIT
 */

import { useState } from "react";
import { Button, Popup } from "semantic-ui-react";
import { i18next } from "@translations/invenio_app_rdm/i18next";
import PropTypes from "prop-types";
import { OwnershipTransferModal } from "./OwnershipTransfer/OwnershipTransferModal";

const ownershipTransferDefaultProp = {};
export const OwnershipTransfer = ({
  disabled = false,
  record,
  ownershipTransfer = ownershipTransferDefaultProp,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const handleOpen = () => setModalOpen(true);
  const handleClose = () => setModalOpen(false);

  return (
    <>
      <Popup
        content={i18next.t("It is not possible to transfer this record.")}
        disabled={!disabled}
        trigger={
          <span>
            {ownershipTransfer.existing_request ? (
              <Button
                fluid
                as="a"
                href={ownershipTransfer.existing_request}
                className="basic"
                icon="external alternate"
                labelPosition="left"
                content={i18next.t("View transfer request")}
              />
            ) : (
              <Button
                fluid
                onClick={handleOpen}
                disabled={disabled}
                className="basic"
                aria-haspopup="dialog"
                icon="exchange"
                labelPosition="left"
                content={i18next.t("Transfer ownership")}
              />
            )}
          </span>
        }
      />
      <OwnershipTransferModal
        record={record}
        open={modalOpen}
        handleClose={handleClose}
        ownershipTransfer={ownershipTransfer}
      />
    </>
  );
};

OwnershipTransfer.propTypes = {
  disabled: PropTypes.bool,
  record: PropTypes.object.isRequired,
  ownershipTransfer: PropTypes.object,
};
