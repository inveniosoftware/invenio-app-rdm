/*
 * SPDX-FileCopyrightText: 2026 CERN.
 * SPDX-License-Identifier: MIT
 */

import { useEffect, useRef, useState } from "react";
import { i18next } from "@translations/invenio_app_rdm/i18next";
import PropTypes from "prop-types";
import { ErrorMessage, http, withCancel } from "react-invenio-forms";
import {
  Button,
  Form,
  Input,
  Message,
  Modal,
  ModalActions,
  ModalContent,
  ModalHeader,
} from "semantic-ui-react";
import { MembersSearchBar } from "@js/invenio_communities/members/invitations/invitationsModal/MemberSearchBar";

const buildUsersSearchUrl = (record) =>
  record.links?.request_ownership_transfer_users ||
  `/api/records/${record.id}/request-ownership-transfer/users`;

const backendErrorMessage = (error) => {
  const data = error?.response?.data;
  const errorsText = Array.isArray(data?.errors)
    ? data.errors
        .flatMap((err) => (Array.isArray(err.messages) ? err.messages : [err.messages]))
        .filter(Boolean)
        .join(" ")
    : "";
  return (
    errorsText ||
    data?.message ||
    error?.message ||
    i18next.t("Unable to request ownership transfer.")
  );
};

export const OwnershipTransferModal = ({
  record,
  open,
  handleClose,
  ownershipTransfer,
}) => {
  const [selected, setSelected] = useState({});
  const [submittedUser, setSubmittedUser] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(undefined);
  const lastSuggestions = useRef([]);
  const prevSelectedIds = useRef(new Set());
  const submitCancellableRef = useRef(null);

  useEffect(
    () => () => {
      // Invalidate a pending submission on unmount so its callback cannot
      // update state or navigate. Cancellation does not undo the server work.
      submitCancellableRef.current?.cancel();
    },
    []
  );

  const resetSelection = () => {
    setSelected({});
    prevSelectedIds.current = new Set();
  };

  const onClose = () => {
    if (loading) {
      // A submission is in flight: keep Cancel, Escape and the close icon
      // from dismissing the dialog, so its pending callback cannot act on
      // a dialog the owner believes to be closed (or a freshly reopened
      // one). The request is submitted either way.
      return;
    }
    resetSelection();
    setSubmittedUser(null);
    setError(undefined);
    handleClose();
  };

  const fetchMembers = async (query) => {
    const url = `${buildUsersSearchUrl(record)}?q=${encodeURIComponent(query)}`;
    const response = await http.get(url);
    lastSuggestions.current = response.data?.hits?.hits || [];
    return response;
  };

  const handleChange = (members) => {
    // MembersSearchBar mutates `selectedMembers` in place, so copy to trigger
    // a re-render, and keep only the newly picked member: a record has a
    // single owner. The latest pick cannot be inferred from `Object.keys`,
    // because numeric-like keys iterate in ascending order ("10" before
    // "20") instead of insertion order — diff against the previous
    // selection instead.
    const currentIds = new Set(Object.keys(members));
    let addedId = null;
    currentIds.forEach((id) => {
      if (!prevSelectedIds.current.has(id)) {
        addedId = id;
      }
    });
    if (addedId === null) {
      // Nothing was added: a selection was removed. Keep a single remaining
      // member, otherwise clear the selection.
      const remaining = [...currentIds];
      addedId = remaining.length === 1 ? remaining[0] : null;
    }
    const nextSelected = addedId ? { [addedId]: members[addedId] } : {};
    // Track the retained single-member selection (the object passed back to
    // MembersSearchBar on the next render), not the intermediate multi-member
    // set produced by this mutation — otherwise re-picking a previously seen
    // member would look like nothing was added.
    prevSelectedIds.current = new Set(Object.keys(nextSelected));
    setSelected(nextSelected);
    setError(undefined);
  };

  const selectedIds = Object.keys(selected);
  const selectedUser = selectedIds.length === 1 ? selected[selectedIds[0]] : null;

  const recipientName = (user) => {
    if (!user) return null;
    const raw = lastSuggestions.current.find((u) => String(u.id) === String(user.id));
    if (raw?.username) return raw.username;
    const match = /<([^>]+)>\s*$/.exec(user.name || "");
    if (match) return match[1];
    return user.name || user.profile?.full_name || raw?.profile?.full_name || user.id;
  };

  // While a submission is pending, keep showing the submitted recipient.
  const activeUser = submittedUser || selectedUser;
  const activeName = recipientName(activeUser);

  const handleSubmit = async () => {
    if (!selectedUser) {
      setError(i18next.t("Please select a new owner."));
      return;
    }
    if (!record.links?.request_ownership_transfer) {
      setError(i18next.t("Could not submit ownership transfer request."));
      return;
    }
    setSubmittedUser(selectedUser);
    setLoading(true);
    setError(undefined);
    const cancellable = withCancel(
      http.post(record.links.request_ownership_transfer, {
        receiver: String(selectedUser.id),
      })
    );
    submitCancellableRef.current = cancellable;
    try {
      const response = await cancellable.promise;
      const data = response.data;
      if (response.status === 201 || response.status === 200) {
        const url = data.links?.self_html || ownershipTransfer?.existing_request;
        if (url) {
          window.location.href = url;
        } else {
          window.location.reload();
        }
      } else {
        window.location.reload();
      }
    } catch (e) {
      // Cancelled because the modal unmounted: do not update state.
      if (e === "UNMOUNTED") return;
      setError(backendErrorMessage(e));
      console.error(e);
      setSubmittedUser(null);
      setLoading(false);
    } finally {
      if (submitCancellableRef.current === cancellable) {
        submitCancellableRef.current = null;
      }
    }
  };

  const onKeyDown = (e) => e.stopPropagation();

  return (
    <Modal
      open={open}
      closeIcon
      onClose={onClose}
      role="dialog"
      aria-modal="true"
      size="tiny"
      closeOnDimmerClick={false}
      closeOnEscape={!loading}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      <ModalHeader>{i18next.t("Transfer ownership")}</ModalHeader>
      <ModalContent>
        <p>
          {i18next.t(
            "Transfer this record to another user. The new owner will need to accept the request before the transfer takes effect."
          )}
        </p>
        <Form>
          <Form.Field>
            <label>{i18next.t("New owner")}</label>
            {loading && submittedUser ? (
              <Input
                fluid
                disabled
                readOnly
                value={activeName}
                aria-label={i18next.t("New owner")}
              />
            ) : (
              <MembersSearchBar
                existingEntities={[]}
                existingEntitiesDescription={i18next.t("Already selected")}
                fetchMembers={fetchMembers}
                selectedMembers={selected}
                handleChange={handleChange}
                searchType="user"
                placeholder={i18next.t("Search by full name or username")}
              />
            )}
          </Form.Field>
        </Form>
        {activeUser && (
          <Message info>
            {i18next.t(
              "Clicking request transfer will open a request to transfer ownership to {{name}}.",
              {
                name: activeName,
              }
            )}
          </Message>
        )}
        {error && (
          <ErrorMessage
            header={i18next.t("Unable to request ownership transfer.")}
            content={typeof error === "string" ? error : error.message}
            icon="exclamation"
            className="text-align-left"
            negative
          />
        )}
      </ModalContent>
      <ModalActions>
        <Button
          type="button"
          onClick={onClose}
          content={i18next.t("Cancel")}
          floated="left"
          disabled={loading}
        />
        <Button
          type="button"
          content={i18next.t("Request transfer")}
          className="primary"
          icon="exchange"
          onClick={handleSubmit}
          loading={loading}
          disabled={loading || !selectedUser}
        />
      </ModalActions>
    </Modal>
  );
};

OwnershipTransferModal.propTypes = {
  record: PropTypes.object.isRequired,
  open: PropTypes.bool.isRequired,
  handleClose: PropTypes.func.isRequired,
  ownershipTransfer: PropTypes.object,
};
