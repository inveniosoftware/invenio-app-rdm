import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { i18next } from "@translations/invenio_app_rdm/i18next";
import { SuggestionsContext } from "./Context";
import {
  getSuggestionBackend,
  getSuggester,
  getValueAt,
  resolveEndpoint,
  serializeValue,
} from "../../suggestions/registry";

const STATUS = {
  IDLE: "idle",
  TRIGGERING: "triggering",
  STREAMING: "streaming",
  SUCCESS: "success",
  ERROR: "error",
};

const SUGGESTION_PENDING = "pending";
const SUGGESTION_APPLIED = "applied";
const SUGGESTION_DENIED = "denied";

const getDraftId = (record) => {
  const id = record?.id;
  return id && id !== "null" && id !== "undefined" ? id : null;
};

const getRichEditor = (fieldPath) => {
  if (typeof document === "undefined" || typeof window === "undefined") return null;

  const fieldElement = document.getElementById(fieldPath);
  if (!fieldElement) return null;

  const editorId = fieldElement.querySelector("textarea")?.id;
  const editorManager = window.hugerte;
  return editorId && typeof editorManager?.get === "function"
    ? editorManager.get(editorId)
    : null;
};

const setRichEditorContent = (fieldPath, value) => {
  if (typeof value !== "string") return;

  const editor = getRichEditor(fieldPath);
  if (!editor) return;

  const updateEditor = () => {
    editor.setContent(value, { no_events: true });
    editor.save?.();
  };

  if (editor.initialized === false && typeof editor.on === "function") {
    editor.on("init", updateEditor);
    return;
  }

  updateEditor();
};

export const SuggestionsProvider = ({ children = null }) => {
  const [state, setState] = useState({
    status: STATUS.IDLE,
    error: null,
    suggestions: [],
    activeFileKey: null,
    recordId: null,
    runId: 0,
  });
  const eventSourceRef = useRef(null);
  const streamTimeoutIdRef = useRef(null);
  const runCounterRef = useRef(0);

  useEffect(() => {
    return () => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      if (streamTimeoutIdRef.current) {
        clearTimeout(streamTimeoutIdRef.current);
        streamTimeoutIdRef.current = null;
      }
    };
  }, []);

  const closeEventSource = () => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  };

  const clearStreamTimeout = () => {
    if (streamTimeoutIdRef.current) {
      clearTimeout(streamTimeoutIdRef.current);
      streamTimeoutIdRef.current = null;
    }
  };

  const updateSuggestionStatus = (id, status) => {
    setState((prev) => ({
      ...prev,
      suggestions: prev.suggestions.map((s) => (s.id === id ? { ...s, status } : s)),
    }));
  };

  const removeSuggestedItem = (id, index, emptyStatus) => {
    setState((prev) => ({
      ...prev,
      suggestions: prev.suggestions.map((s) => {
        if (s.id !== id || !Array.isArray(s.value)) return s;

        const value = s.value.filter((_, currentIndex) => currentIndex !== index);
        return {
          ...s,
          value,
          status: value.length > 0 ? SUGGESTION_PENDING : emptyStatus,
        };
      }),
    }));
  };

  const receiveSuggestions = (workflowId, suggestions) => {
    if (!Array.isArray(suggestions)) {
      throw new Error(i18next.t("Malformed extracted metadata result."));
    }

    runCounterRef.current += 1;
    const runId = runCounterRef.current;
    setState((prev) => ({
      ...prev,
      status: STATUS.SUCCESS,
      workflowId,
      runId,
      suggestions: suggestions.map((s, index) => ({
        ...s,
        id: `${s.field}:${index}`,
        status: SUGGESTION_PENDING,
      })),
    }));
  };

  const trigger = (record, fileKey = null) => {
    if (!record) return;
    const draftId = getDraftId(record);
    if (!draftId) {
      setState((prev) => ({
        ...prev,
        status: STATUS.ERROR,
        error: i18next.t("Save the draft before extracting metadata."),
        activeFileKey: fileKey,
      }));
      return;
    }

    closeEventSource();
    clearStreamTimeout();

    const backend = getSuggestionBackend();
    if (!backend) return;

    setState((prev) => ({
      ...prev,
      status: STATUS.TRIGGERING,
      error: null,
      activeFileKey: fileKey,
      recordId: draftId,
    }));

    const requestOptions = { method: "POST" };
    if (fileKey) {
      requestOptions.headers = { "Content-Type": "application/json" };
      requestOptions.body = JSON.stringify({ fileKey });
    }

    fetch(resolveEndpoint(backend.trigger, draftId, fileKey), requestOptions)
      .then((res) => {
        if (!res.ok) {
          return res.text().then((body) => {
            throw new Error(body || `HTTP ${res.status}`);
          });
        }
        return res.json();
      })
      .then((response) => {
        const {
          workflowId = null,
          streamUrl,
          workflowUrl,
          suggestions: immediateSuggestions,
        } = response ?? {};

        if (immediateSuggestions !== undefined) {
          receiveSuggestions(workflowId, immediateSuggestions);
          return;
        }

        if (!streamUrl || !workflowUrl) {
          throw new Error(
            i18next.t(
              "Malformed response from the suggestion service: expected suggestions or a stream to follow."
            )
          );
        }

        setState((prev) => ({
          ...prev,
          status: STATUS.STREAMING,
          workflowId,
        }));

        const source = new EventSource(streamUrl);
        eventSourceRef.current = source;

        streamTimeoutIdRef.current = setTimeout(() => {
          closeEventSource();
          setState((prev) => ({
            ...prev,
            status: STATUS.ERROR,
            error: i18next.t("Metadata extraction timed out."),
          }));
        }, backend.timeout);

        source.onmessage = (event) => {
          if (event.data === "ERROR") {
            clearStreamTimeout();
            closeEventSource();
            setState((prev) => ({
              ...prev,
              status: STATUS.ERROR,
              error: i18next.t("Metadata extraction failed."),
            }));
            return;
          }

          if (event.data !== "SUCCESS") return;

          clearStreamTimeout();
          closeEventSource();

          fetch(workflowUrl)
            .then((res) => {
              if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
              }
              return res.json();
            })
            .then((workflow) => {
              receiveSuggestions(workflowId, workflow?.result?.suggestions ?? []);
            })
            .catch(() => {
              setState((prev) => ({
                ...prev,
                status: STATUS.ERROR,
                error: i18next.t("Failed to fetch extracted metadata result."),
              }));
            });
        };
        source.onerror = () => {
          if (!eventSourceRef.current) return;
          clearStreamTimeout();
          closeEventSource();
          setState((prev) => ({
            ...prev,
            status: STATUS.ERROR,
            error: i18next.t(
              "An unexpected error occurred while streaming the workflow results."
            ),
          }));
        };
      })
      .catch((err) => {
        let message = err.message;
        try {
          const parsed = JSON.parse(err.message);
          message = parsed.error || parsed.detail || parsed.message || err.message;
        } catch {
          // Just use the raw mesage
        }
        setState((prev) => ({
          ...prev,
          status: STATUS.ERROR,
          error: message,
        }));
      });
  };

  const applyValue = (formik, entry, rawValue) => {
    const current = getValueAt(formik.values, entry.fieldPath);
    const next = entry.apply(current, serializeValue(entry, rawValue));
    formik.setFieldValue(entry.fieldPath, next);
    if (typeof next === "string") {
      setRichEditorContent(entry.fieldPath, next);
    }
  };

  const apply = (formik, id, valueIndex = null) => {
    const suggestion = state.suggestions.find((s) => s.id === id);
    const entry = suggestion && getSuggester(suggestion.field);
    if (!suggestion || !entry) return;

    if (Array.isArray(suggestion.value) && entry.strategyName === "append") {
      if (valueIndex === null) {
        if (suggestion.value.length === 0) return;
        applyValue(formik, entry, suggestion.value);
        updateSuggestionStatus(id, SUGGESTION_APPLIED);
        return;
      }

      const item = suggestion.value[valueIndex];
      if (!item) return;
      applyValue(formik, entry, [item]);
      removeSuggestedItem(id, valueIndex, SUGGESTION_APPLIED);
      return;
    }

    applyValue(formik, entry, suggestion.value);
    updateSuggestionStatus(id, SUGGESTION_APPLIED);
  };

  const deny = (id, valueIndex = null) => {
    const suggestion = state.suggestions.find((s) => s.id === id);
    if (!suggestion) return;

    if (Array.isArray(suggestion.value) && valueIndex !== null) {
      removeSuggestedItem(id, valueIndex, SUGGESTION_DENIED);
      return;
    }

    updateSuggestionStatus(id, SUGGESTION_DENIED);
  };

  const sendFeedback = (field, rating, comment = null) => {
    const { workflowId, recordId } = state;
    const backend = getSuggestionBackend();
    if (!backend?.feedback || !workflowId || !recordId) return;

    fetch(resolveEndpoint(backend.feedback, recordId), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workflowId,
        fieldPath: field,
        rating,
        comment,
      }),
    }).catch((e) => {
      console.error(e);
    });
  };

  const dismissError = () => {
    setState((prev) => ({ ...prev, error: null }));
  };

  const { status, error, activeFileKey } = state;
  const value = {
    status,
    error,
    activeFileKey,
    workflowId: state.workflowId,
    runId: state.runId,
    suggestions: state.suggestions,
    isLoading: status === STATUS.TRIGGERING || status === STATUS.STREAMING,
    trigger,
    apply,
    deny,
    sendFeedback,
    dismissError,
  };

  return (
    <SuggestionsContext.Provider value={value}>{children}</SuggestionsContext.Provider>
  );
};

SuggestionsProvider.propTypes = {
  children: PropTypes.node,
};
