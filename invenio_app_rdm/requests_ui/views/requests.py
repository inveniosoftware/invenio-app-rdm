# SPDX-FileCopyrightText: 2019-2026 CERN.
# SPDX-FileCopyrightText: 2019-2026 Northwestern University.
# SPDX-FileCopyrightText: 2022 TU Wien.
# SPDX-License-Identifier: MIT

"""Request views module."""

from flask import abort, current_app, g, redirect, render_template, request
from flask_login import current_user, login_required
from invenio_base import invenio_url_for
from invenio_checks.api import ChecksAPI
from invenio_communities.config import COMMUNITIES_ROLES
from invenio_communities.members.services.request import CommunityInvitation
from invenio_communities.proxies import current_identities_cache
from invenio_communities.subcommunities.services.request import (
    SubCommunityInvitationRequest,
    SubCommunityRequest,
)
from invenio_communities.utils import identity_cache_key
from invenio_communities.views.communities import (
    MEMBERS_PERMISSIONS,
    render_community_theme_template,
)
from invenio_communities.views.decorators import pass_community
from invenio_i18n.ext import current_i18n
from invenio_pidstore.errors import PIDDoesNotExistError
from invenio_rdm_records.proxies import current_rdm_records_service
from invenio_rdm_records.requests import CommunityInclusion, CommunitySubmission
from invenio_rdm_records.resources.serializers import UIJSONSerializer
from invenio_rdm_records.services.errors import RecordDeletedException
from invenio_rdm_records.services.generators import CommunityInclusionNeed
from invenio_records_resources.services.errors import PermissionDeniedError
from invenio_requests.customizations import AcceptAction
from invenio_requests.resolvers.registry import ResolverRegistry
from invenio_requests.views.decorators import pass_request
from invenio_users_resources.proxies import current_user_resources
from invenio_vocabularies.proxies import current_service as vocabulary_service
from marshmallow_utils.fields.babel import gettext_from_dict
from sqlalchemy.orm.exc import NoResultFound

from ...records_ui.utils import get_external_resources
from ...records_ui.views.decorators import (
    draft_files_service,
    draft_media_files_service,
    files_service,
    media_files_service,
)
from ...records_ui.views.deposits import (
    get_user_communities_memberships,
    load_custom_fields,
)


def _resolve_topic_record(request):
    """Resolve the record in the topic, when it is a draft or a published record."""
    creator_id = request["expanded"].get("created_by", {}).get("id", None)
    user_owns_request = str(creator_id) == str(current_user.id)

    if request["is_closed"] and not user_owns_request:
        return dict(permissions={}, record_ui=None, record=None)

    record = None
    # parse the topic field to get the draft/record pid `record:abcd-efgh`
    entity = ResolverRegistry.resolve_entity_proxy(request["topic"])
    pid = entity._parse_ref_dict_id()

    request_type = request["type"]
    is_record_inclusion = request_type == CommunityInclusion.type_id

    try:
        if is_record_inclusion:
            community = request["receiver"]["community"]
            # Get the roles that can curate and in consequence should be able to see the record of the inclusion request
            can_curate_roles = {
                role["name"]
                for role in COMMUNITIES_ROLES
                if role.get("can_curate", False)
            }
            cache_key = identity_cache_key(g.identity)
            user_community_roles = current_identities_cache.get(cache_key)
            for community_id, role in user_community_roles:
                if community_id == community and role in can_curate_roles:
                    # This need should not be reused, see CommunityInclusionReviewers generator docstring for more info
                    community_inclusion_need = CommunityInclusionNeed(
                        pid
                    )  # pid is the record pid
                    g.identity.provides.add(community_inclusion_need)
                    break
            # read published record
            record = current_rdm_records_service.read(g.identity, pid, expand=True)
        else:
            # read draft
            record = current_rdm_records_service.read_draft(
                g.identity, pid, expand=True
            )
    except (
        NoResultFound,
        PIDDoesNotExistError,
        RecordDeletedException,
        PermissionDeniedError,
    ):
        # We catch PIDDoesNotExistError because a published record with
        # a soft-deleted draft will raise this error. The lines below
        # will catch the case that a id does not exists and raise a
        # PIDDoesNotExistError that can be handled as 404 in the resource
        # layer.
        try:
            # read published record
            record = current_rdm_records_service.read(g.identity, pid, expand=True)
        except (NoResultFound, RecordDeletedException, PermissionDeniedError):
            # record tab not displayed when the record is not found
            # the request is probably not open anymore
            pass

    if record:
        record_ui = UIJSONSerializer().dump_obj(record.to_dict())
        permissions = record.has_permissions_to(
            [
                "edit",
                "new_version",
                "manage",
                "update_draft",
                "read_files",
                "review",
                "read",
            ]
        )
        return dict(
            permissions=permissions,
            record_ui=record_ui,
            record=record,
        )

    return dict(permissions={}, record_ui=None, record=None)


def _list_files(service, record_pid):
    return service.list_files(id_=record_pid, identity=g.identity).to_dict()


def _resolve_record_or_draft_files(record, request):
    """Resolve the record's or draft's files.

    Returns None if the record has no files, files are disabled, or if the
    user doesn't have permission to access them (e.g. user-access-request
    where the requester can view the request but not the record's files).
    """
    if not record or not record["files"]["enabled"]:
        return None

    record_pid = record["id"]
    is_draft = record.get("is_draft", False)

    primary_service = draft_files_service() if is_draft else files_service()
    fallback_service = files_service()

    try:
        return _list_files(primary_service, record_pid)
    except NoResultFound:
        try:
            return _list_files(fallback_service, record_pid)
        except PermissionDeniedError:
            return None
    except PermissionDeniedError:
        return None


def _resolve_record_or_draft_media_files(record, request):
    """Resolve the record's or draft's media files.

    Returns None if the record has no media files, media files are disabled,
    or if the user doesn't have permission to access them (e.g. user-access-request
    where the requester can view the request but not the record's media files).
    """
    if not record or not record["media_files"]["enabled"]:
        return None

    record_pid = record["id"]
    is_draft = record.get("is_draft", False)

    primary_service = draft_media_files_service() if is_draft else media_files_service()
    fallback_service = media_files_service()

    try:
        return _list_files(primary_service, record_pid)
    except NoResultFound:
        try:
            return _list_files(fallback_service, record_pid)
        except PermissionDeniedError:
            return None
    except PermissionDeniedError:
        return None


@login_required
@pass_request(expand=True)
def user_dashboard_request_view(request, **kwargs):
    """User dashboard request details view."""
    avatar = current_user_resources.users_service.links_item_tpl.expand(
        g.identity, current_user
    )["avatar"]

    request_type = request["type"]
    request_is_accepted = request["status"] == AcceptAction.status_to

    has_topic = request["topic"] is not None
    has_record_topic = has_topic and "record" in request["topic"]
    has_community_topic = has_topic and "community" in request["topic"]
    is_record_inclusion = request_type == CommunityInclusion.type_id
    request_permissions = request.has_permissions_to(
        ["action_accept", "lock_request", "create_comment", "reply_comment"]
    )

    if request_type == "ownership-transfer" and not has_record_topic:
        # Ownership transfer requests are records-only; legacy community
        # requests have no user-dashboard view.
        abort(404)

    if has_record_topic:
        # Submission or inclusion request
        topic = _resolve_topic_record(request)
        record_ui = topic["record_ui"]
        record = topic["record"]
        is_draft = record_ui["is_draft"] if record_ui else False
        is_published = record_ui["is_published"] if record_ui else False
        has_draft = record._record.has_draft if record else False

        files = _resolve_record_or_draft_files(record_ui, request)
        media_files = _resolve_record_or_draft_media_files(record_ui, request)

        checks = None
        if current_app.config.get("CHECKS_ENABLED", False) and record:
            community_id = (request["receiver"] or {}).get("community")
            if is_record_inclusion and has_draft:
                checks = ChecksAPI.get_runs(
                    record._record, is_draft=True, community_id=community_id
                )
            else:
                checks = ChecksAPI.get_runs(record._record, community_id=community_id)

        if request_type == "record-deletion":
            reason_title = vocabulary_service.read(
                g.identity,
                ("removalreasons", request["payload"]["reason"]),
            ).to_dict()
            request["payload"]["reason_label"] = gettext_from_dict(
                reason_title["title"],
                current_i18n.locale,
                current_app.config.get("BABEL_DEFAULT_LOCALE", "en"),
            )

        return render_template(
            f"invenio_requests/{request_type}/index.html",
            base_template="invenio_app_rdm/users/base.html",
            user_avatar=avatar,
            invenio_request=request.to_dict(),
            record_ui=record_ui,
            record=record,
            checks=checks,
            permissions={**topic["permissions"], **request_permissions},
            is_preview=is_draft,  # preview only when draft
            is_draft=is_draft,
            is_published=is_published,
            has_draft=has_draft,
            request_is_accepted=request_is_accepted,
            files=files,
            media_files=media_files,
            is_user_dashboard=True,
            custom_fields_ui=load_custom_fields()["ui"],
            user_communities_memberships=get_user_communities_memberships(),
            external_resources=get_external_resources(record),
            include_deleted=False,
        )

    elif has_community_topic or not has_topic:
        # Invitation or membership request
        return render_template(
            f"invenio_requests/{request_type}/user_dashboard.html",
            base_template="invenio_app_rdm/users/base.html",
            user_avatar=avatar,
            invenio_request=request.to_dict(),
            permissions={**request_permissions},
            include_deleted=False,
            is_user_dashboard=True,
        )

    topic = _resolve_topic_record(request)
    record_ui = topic["record_ui"]

    return render_template(
        f"invenio_requests/{request_type}/index.html",
        base_template="invenio_app_rdm/users/base.html",
        user_avatar=avatar,
        record=record,
        record_ui=record_ui,
        permissions={**topic["permissions"], **request_permissions},
        invenio_request=request.to_dict(),
        request_is_accepted=request_is_accepted,
        include_deleted=False,
    )


@login_required
@pass_request(expand=True)
@pass_community(serialize=True)
def community_dashboard_request_view(request, community, community_ui, **kwargs):
    """Community dashboard requests details view."""
    avatar = current_user_resources.users_service.links_item_tpl.expand(
        g.identity, current_user
    )["avatar"]

    request_type = request["type"]

    if request_type == "ownership-transfer":
        # Ownership transfer requests are records-only and have no community
        # dashboard view.
        abort(404)

    is_draft_submission = request_type == CommunitySubmission.type_id
    is_record_inclusion = request_type == CommunityInclusion.type_id
    is_member_invitation = request_type == CommunityInvitation.type_id
    is_subcommunity_request = request_type == SubCommunityRequest.type_id
    is_subcommunity_invitation_request = (
        request_type == SubCommunityInvitationRequest.type_id
    )
    request_is_accepted = request["status"] == AcceptAction.status_to

    permissions = community.has_permissions_to(
        ["update", "read", "search_requests", "search_invites", "submit_record"]
    )
    request_permissions = request.has_permissions_to(
        ["action_accept", "lock_request", "create_comment", "reply_comment"]
    )
    # Add request specific permissions so that reviewers can be selected from community curators
    permissions.update(request_permissions)

    if is_draft_submission or is_record_inclusion:
        topic = _resolve_topic_record(request)
        record_ui = topic["record_ui"]
        record = topic["record"]
        is_draft = record_ui["is_draft"] if record_ui else False
        is_published = record_ui["is_published"] if record_ui else False
        has_draft = record._record.has_draft if record else False
        permissions.update(topic["permissions"])

        files = _resolve_record_or_draft_files(record_ui, request)
        media_files = _resolve_record_or_draft_media_files(record_ui, request)

        checks = None
        if current_app.config.get("CHECKS_ENABLED", False) and record:
            if is_record_inclusion and has_draft:
                checks = ChecksAPI.get_runs(
                    record._record, is_draft=True, community_id=community.id
                )
            else:
                checks = ChecksAPI.get_runs(record._record, community_id=community.id)

        return render_community_theme_template(
            f"invenio_requests/{request_type}/index.html",
            theme=community.to_dict().get("theme", {}),
            base_template="invenio_communities/details/base.html",
            invenio_request=request.to_dict(),
            record=record,
            record_ui=record_ui,
            community=community,
            community_ui=community_ui,
            checks=checks,
            permissions=permissions,
            is_preview=is_draft,  # preview only when draft
            is_draft=is_draft,
            has_draft=has_draft,
            is_published=is_published,
            request_is_accepted=request_is_accepted,
            files=files,
            media_files=media_files,
            user_avatar=avatar,
            custom_fields_ui=load_custom_fields()["ui"],
            user_communities_memberships=get_user_communities_memberships(),
            external_resources=get_external_resources(record),
            include_deleted=False,
        )

    elif is_member_invitation:
        # From legacy of this view serving
        # /communities/<community pid>/requests/<request pid>
        return redirect(
            invenio_url_for(
                "invenio_app_rdm_requests.community_dashboard_invitation_view",
                pid_value=kwargs["pid_value"],
                request_pid_value=kwargs["request_pid_value"],
            )
        )

    elif is_subcommunity_request or is_subcommunity_invitation_request:
        checks = None
        subcommunity_slug = (
            request.to_dict().get("expanded", {}).get("topic", {}).get("slug")
        )
        if current_app.config.get("CHECKS_SUBCOMMUNITY_ENABLED", False):
            topic_entity = ResolverRegistry.resolve_entity_proxy(
                request._request.topic.reference_dict
            ).resolve()
            checks = (
                ChecksAPI.get_runs(
                    topic_entity,
                    is_draft=False,
                    community_id=community.id,
                )
                or None
            )

        return render_community_theme_template(
            f"invenio_requests/{request_type}/index.html",
            theme=community.to_dict().get("theme", {}),
            base_template="invenio_communities/details/base.html",
            invenio_request=request.to_dict(),
            community=community,
            community_ui=community_ui,
            subcommunity_slug=subcommunity_slug,
            checks=checks,
            permissions=permissions,
            request_is_accepted=request_is_accepted,
            user_avatar=avatar,
            include_deleted=False,
        )


@login_required
@pass_request(expand=True)
@pass_community(serialize=True)
def community_dashboard_invitation_view(request, community, community_ui, **kwargs):
    """Community dashboard's invitation view."""
    request_type = request["type"]
    permissions = community.has_permissions_to(MEMBERS_PERMISSIONS)
    request_permissions = request.has_permissions_to(
        ["action_cancel", "lock_request", "create_comment", "reply_comment"]
    )
    permissions.update(request_permissions)

    if not permissions["can_search_invites"]:
        raise PermissionDeniedError()

    # TODO: This should just be a context_processor or filter
    avatar = current_user_resources.users_service.links_item_tpl.expand(
        g.identity, current_user
    )["avatar"]

    return render_community_theme_template(
        f"invenio_requests/{request_type}/community_dashboard.html",
        theme=community.to_dict().get("theme", {}),
        base_template="invenio_communities/details/members/base.html",
        invenio_request=request.to_dict(),  # so to not clash with flask's `request`
        community=community,
        community_ui=community_ui,
        permissions=permissions,
        user_avatar=avatar,
    )


@login_required
@pass_request(expand=True)
@pass_community(serialize=True)
def community_dashboard_membership_request_view(
    request, community, community_ui, **kwargs
):
    """Community dashboard's membership request view."""
    request_type = request["type"]
    permissions = community.has_permissions_to(MEMBERS_PERMISSIONS)
    request_permissions = request.has_permissions_to(
        [
            "action_accept",
            "action_decline",
            "lock_request",
            "create_comment",
            "reply_comment",
        ]
    )
    permissions.update(request_permissions)

    if not permissions["can_search_membership_requests"]:
        raise PermissionDeniedError()

    # TODO: This should just be a context_processor or filter
    avatar = current_user_resources.users_service.links_item_tpl.expand(
        g.identity, current_user
    )["avatar"]

    return render_community_theme_template(
        f"invenio_requests/{request_type}/community_dashboard.html",
        theme=community.to_dict().get("theme", {}),
        base_template="invenio_communities/details/members/base.html",
        invenio_request=request.to_dict(),  # so to not clash with flask's `request`
        community=community,
        community_ui=community_ui,
        permissions=permissions,
        user_avatar=avatar,
    )


@login_required
def rerun_check_view(check_run_id):
    """Manually rerun a check."""
    ChecksAPI.rerun_check(
        check_run_id,
        g.identity,
    )

    target = request.referrer or "/"
    return_hash = request.form.get("return_hash")
    if return_hash:
        target = f"{target}#{return_hash}"

    return redirect(target)


def is_accepted_request(request_dict):
    """Jinja test for if request is accepted."""
    return request_dict["status"] == AcceptAction.status_to
