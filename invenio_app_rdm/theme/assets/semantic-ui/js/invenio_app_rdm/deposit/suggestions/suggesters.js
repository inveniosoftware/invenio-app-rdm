//   import {
//     isPdfFile,
//     registerSuggester,
//     registerSuggestionBackend,
//   } from "../../suggestions/registry";
//
//   registerSuggestionBackend({
//     trigger: (draftId) => `/uploads/${encodeURIComponent(draftId)}/suggestions`,
//     acceptsFile: isPdfFile,
//   });
//   registerSuggester({ field: "title", label: "Title" });
