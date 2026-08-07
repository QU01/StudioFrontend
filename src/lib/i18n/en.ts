// English dictionary — the default locale (D-i18n, quick task 260807-gvq).
//
// Client-only i18n: a plain TypeScript object consumed through `useT()`. No
// `next-intl`, no middleware, no locale route segments — D-21 (static export,
// client components, no router) forbids all three.
//
// NOTE: spec identifiers (`nombre`, `unidad`, `dominio`, `descripcion`,
// `metadatos`, `costo`, `barato`, `caro`, `soft`, `hard`, …) are persisted data
// keys and are NEVER translated. Only the labels around them live here.

export const en = {
  common: {
    back: "Back",
    cancel: "Cancel",
    retry: "Retry",
    delete: "Delete",
    save: "Save",
    close: "Close",
    loading: "Loading…",
    open: "Open",
    search: "Search",
    create: "Create",
    apply: "Apply",
    discard: "Discard",
  },
  settings: {
    language: {
      label: "Language",
      english: "English",
      spanish: "Español",
      helper:
        "Applies to the Domain Models section. Other sections follow as they are migrated.",
    },
  },
  domainModels: {
    nav: {
      label: "Domain Models",
    },
    errors: {
      registryUnavailable: "The Domain Model registry could not be read",
      conflictImmutable: "That version already exists with different content",
      registryIntegrity: "The registry does not match what is on disk",
      notFound: "That Domain Model version does not exist",
      templateUnknown: "That template is not available",
      publishFailed: "The Domain Model could not be published",
      deleteFailed: "The Domain Model could not be deleted",
      instantiateFailed: "The template could not be instantiated",
      providerFailed: "The AI provider did not answer",
      networkFailed: "The backend is unreachable",
    },
    validation: {
      title: "Invalid spec — fix before continuing",
      too_short: "Needs at least one entry.",
      missing: "This field is required.",
      string_too_short: "This text cannot be empty.",
      value_error: "The value does not satisfy this field's rule.",
      literal_error: "Only one of the allowed values is accepted here.",
      int_parsing: "Expected a whole number.",
      float_parsing: "Expected a number.",
      extra_forbidden: "This key does not belong to the spec.",
    },
    client: {
      technicalDetail: "Backend detail",
      retryHint: "Check that the backend is running, then try again.",
      bumpVersionHint:
        "Published versions are never overwritten. Raise the version number (for example {version} → a higher one) and save again.",
    },
    list: {
      title: "Domain Models",
      intro:
        "A Domain Model is a versioned, immutable artifact that encodes one piece of physics: its design variables, the quantities it returns, its graded feasibility rules, its validity envelope, and the sandboxed Python that computes it. Publishing mints a permanent name@version. Designers, pipelines and the agent all reference that exact string, so a run can always be traced back to the physics it used.",
      searchPlaceholder: "Search by name or domain",
      sortLabel: "Sort by",
      sortName: "Name",
      sortVersions: "Version count",
      sortDomain: "Domain",
      newModel: "New Domain Model",
      noResults: "No Domain Model matches “{query}”.",
      clearSearch: "Clear search",
      countLabel: "{count} of {total} models",
      errorHint:
        "Check that the local backend is running, then retry. Nothing was lost — the registry lives on disk.",
      empty: {
        title: "You don't have any Domain Models yet",
        body: "Install the turbomachinery template from Templates, or start from scratch by declaring your design variables, quantities of interest, constraints and validity envelope.",
        templates: "Go to Templates",
        scratch: "Create from scratch",
      },
      dialog: {
        title: "New Domain Model",
        description:
          "Pick a name and the first version. The name is the identifier other artifacts reference; the version is immutable once published.",
        nameLabel: "Name",
        namePlaceholder: "compressor-stage",
        versionLabel: "Initial version",
        versionPlaceholder: "0.1.0",
        nameRequired: "Write a name for the Domain Model.",
        nameTaken: "A Domain Model with that name already exists.",
        versionRequired: "Write an initial version, for example 0.1.0.",
        submit: "Open editor",
      },
    },
    card: {
      versionOne: "version",
      versionOther: "versions",
      domain: "domain",
      hash: "hash",
      schema: "schema",
      open: "Open",
      actionsLabel: "Domain Model actions",
      deleteTitle: "Delete Domain Model",
      deleteBodyOne:
        "This removes ‘{name}’ and its {count} version from the local registry. Designers that reference it by name@version will stop resolving it and their runs will fail with an explicit error. This cannot be undone.",
      deleteBodyOther:
        "This removes ‘{name}’ and all {count} versions from the local registry. Designers that reference it by name@version will stop resolving it and their runs will fail with an explicit error. This cannot be undone.",
      deleteConfirm: "Delete Domain Model",
      deleting: "Deleting…",
      deleted: "Domain Model deleted: {name}",
    },
    detail: {
      back: "Back to Domain Models",
      tabVersions: "Versions",
      tabEditor: "Editor",
      colVersion: "version",
      colHash: "hash",
      colDomain: "domain",
      latestLabel: "latest published",
      immutableNote:
        "Every published version is immutable — you never edit a version, you publish a new one.",
    },
  },
} as const;

/**
 * Widens the literal types produced by `as const` back to `string`, so a
 * translated dictionary must match `en`'s *shape* (every key, no extras) while
 * being free to carry different text. This is what makes a missing or
 * misspelled key in `es.ts` a compile error instead of a silent fallback.
 */
export type Widen<T> = T extends string
  ? string
  : { [K in keyof T]: Widen<T[K]> };

export type Dictionary = Widen<typeof en>;
