import PropTypes from "prop-types";

export const SuggestionsAnchor = ({ fieldPath }) => (
  <div className="suggestions-anchor" data-suggestions-anchor={fieldPath} hidden />
);

SuggestionsAnchor.propTypes = {
  fieldPath: PropTypes.string.isRequired,
};

const findAnchorMarker = (fieldPath) =>
  Array.from(document.querySelectorAll("[data-suggestions-anchor]")).find(
    (element) => element.dataset.suggestionsAnchor === fieldPath
  ) ?? null;

const anchorAboveHelpText = (marker) => {
  let element = marker.previousElementSibling;
  while (element?.matches("label.helptext, .suggestions-outlet")) {
    element = element.previousElementSibling;
  }
  return element ?? marker;
};

export const resolveAnchor = (entry) => {
  if (typeof document === "undefined") return null;

  if (typeof entry.anchor === "function") return entry.anchor();
  if (typeof entry.anchor === "string") return document.querySelector(entry.anchor);

  const marker = findAnchorMarker(entry.fieldPath);
  if (marker) return anchorAboveHelpText(marker);

  const byId = document.getElementById(entry.fieldPath);
  if (byId) return byId.closest(".field") ?? byId;

  return (
    document.querySelector(`label[for="${entry.fieldPath}"]`)?.closest(".field") ?? null
  );
};
