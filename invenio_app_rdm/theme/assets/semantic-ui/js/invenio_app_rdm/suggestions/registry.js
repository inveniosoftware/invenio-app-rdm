export const dedupeKey = (value) => {
  const inner = value?.person_or_org ?? value;
  return inner?.id ?? inner?.name ?? inner?.subject ?? JSON.stringify(value);
};

export const STRATEGIES = {
  replace: (current, value) => value,
  append: (current, value) => {
    const list = Array.isArray(current) ? current : [];
    const added = (Array.isArray(value) ? value : [value]).filter(
      (item) => !list.some((entry) => dedupeKey(entry) === dedupeKey(item))
    );
    return [...list, ...added];
  },
  merge: (current, value) => ({ ...(current ?? {}), ...value }),
};

export const getValueAt = (values, path) =>
  path.split(".").reduce((acc, key) => (acc == null ? undefined : acc[key]), values);

export const describeSuggestion = (value) => {
  if (typeof value === "string") return value.replace(/<[^>]+>/g, "");
  if (Array.isArray(value)) {
    return value
      .map(
        (v) =>
          v.person_or_org?.name ||
          v.subject ||
          v.title_l10n?.en ||
          v.id ||
          JSON.stringify(v)
      )
      .join("; ");
  }
  return JSON.stringify(value);
};

const registry = new Map();
const warnedFields = new Set();

export const registerSuggester = ({
  field,
  fieldPath,
  label,
  describe,
  describeItem,
  renderItem,
  serialize,
  serializeItem,
  match,
  anchor,
  apply = "replace",
}) => {
  if (!field) throw new Error("registerSuggester: field is required");
  const strategy = typeof apply === "string" ? STRATEGIES[apply] : apply;
  if (typeof strategy !== "function") {
    throw new Error(`registerSuggester(${field}): unknown strategy ${apply}`);
  }
  registry.set(field, {
    field,
    fieldPath: fieldPath ?? `metadata.${field}`,
    label: label ?? field,
    apply: strategy,
    strategyName: typeof apply === "string" ? apply : "replace",
    describe,
    describeItem,
    renderItem,
    serialize,
    serializeItem,
    match,
    anchor,
  });
};

export const getSuggester = (field) => registry.get(field) ?? null;

export const warnUnregisteredField = (field) => {
  if (!field || warnedFields.has(field)) return;
  warnedFields.add(field);
  console.warn(
    `suggestions: no suggester registered for field "${field}" — register one with registerSuggester() to show its suggestions.`
  );
};

export const serializeValue = (entry, rawValue) => {
  if (Array.isArray(rawValue)) {
    return entry.serializeItem ? rawValue.map(entry.serializeItem) : rawValue;
  }
  return entry.serialize ? entry.serialize(rawValue) : rawValue;
};

const isEmptyValue = (value) =>
  value == null ||
  (typeof value === "string" && value.trim() === "") ||
  (Array.isArray(value) && value.length === 0);

const isSameValue = (a, b) => {
  if (typeof a === "string" && typeof b === "string") return a.trim() === b.trim();
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
};

export const isSuggestionSatisfied = (entry, value, formValues) => {
  if (isEmptyValue(value)) return true;
  if (entry.match) return Boolean(entry.match(value, formValues));

  const current = getValueAt(formValues, entry.fieldPath);
  return isSameValue(entry.apply(current, serializeValue(entry, value)), current);
};

const isEndpoint = (endpoint) =>
  typeof endpoint === "string" || typeof endpoint === "function";

export const DEFAULT_SUGGESTION_TIMEOUT = 180 * 1000;

export const isPdfFile = (file) =>
  file?.mimetype === "application/pdf" ||
  (file?.name?.toLowerCase() ?? "").endsWith(".pdf");

let suggestionBackend = null;

export const registerSuggestionBackend = ({
  trigger,
  feedback,
  acceptsFile = () => true,
  timeout = DEFAULT_SUGGESTION_TIMEOUT,
}) => {
  if (!isEndpoint(trigger)) {
    throw new Error("registerSuggestionBackend: trigger endpoint is required");
  }
  if (feedback !== undefined && !isEndpoint(feedback)) {
    throw new Error("registerSuggestionBackend: feedback must be a URL or a function");
  }
  if (typeof acceptsFile !== "function") {
    throw new Error("registerSuggestionBackend: acceptsFile must be a function");
  }
  if (!Number.isFinite(timeout) || timeout <= 0) {
    throw new Error("registerSuggestionBackend: timeout must be a positive number");
  }
  suggestionBackend = { trigger, feedback, acceptsFile, timeout };
};

export const getSuggestionBackend = () => suggestionBackend;

export const hasSuggestionBackend = () => suggestionBackend !== null;

export const areSuggestionsEnabled = (formConfig) =>
  hasSuggestionBackend() && formConfig?.suggestions_enabled === true;

export const resolveEndpoint = (endpoint, draftId, fileKey = null) =>
  typeof endpoint === "function" ? endpoint(draftId, fileKey) : endpoint;
