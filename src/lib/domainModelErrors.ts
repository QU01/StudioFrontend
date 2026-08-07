// Stable error codes for the Domain Models section (D-i18n-err).
//
// The backend speaks Spanish in its 404/409/422 details. Rather than rewrite
// backend copy (which other clients and tests depend on), the frontend maps the
// backend's *status + stable phrasing* onto a small code union, and the code
// drives the translated headline. The raw backend text is kept as `detail` and
// rendered as a secondary technical line, so nothing is lost.
//
// This module is the ONLY place in the frontend that inspects Spanish backend
// text. If you add a pattern here, name its backend source in a comment.

import type { ValidationError } from "./designers";

export type DomainModelErrorCode =
  | "registryUnavailable"
  | "conflictImmutable"
  | "registryIntegrity"
  | "notFound"
  | "templateUnknown"
  | "publishFailed"
  | "deleteFailed"
  | "instantiateFailed"
  | "providerFailed"
  | "networkFailed";

/** An API failure carrying both a translatable code and the raw backend text. */
export class DomainModelApiError extends Error {
  readonly code: DomainModelErrorCode;
  readonly detail: string;

  constructor(code: DomainModelErrorCode, detail: string) {
    super(detail || code);
    this.name = "DomainModelApiError";
    this.code = code;
    this.detail = detail;
  }
}

/**
 * Classifies a backend failure into a stable code.
 *
 * Pure and synchronous. `status === 0` is the convention for a thrown `fetch`
 * (no response at all).
 *
 * The Spanish patterns below track two backend sources — keep them in sync:
 *   - `backend/app/domain_models/registry.py` (~L148-149, L198, L202, L206):
 *     "ya existe con contenido distinto … inmutables", "no está en el índice",
 *     "ausente en disco", "no coincide con el índice".
 *   - `backend/app/routers/domain_models.py` (~L145-154): "plantilla desconocida: …".
 */
export function classifyBackendDetail(
  status: number,
  detail: string,
  fallback: DomainModelErrorCode = "registryUnavailable"
): DomainModelErrorCode {
  const text = detail ?? "";
  if (status === 409) {
    return /inmutable|ya existe/i.test(text)
      ? "conflictImmutable"
      : "registryIntegrity";
  }
  if (status === 404) {
    return /plantilla desconocida/i.test(text) ? "templateUnknown" : "notFound";
  }
  if (status === 502) return "providerFailed";
  if (status === 0) return "networkFailed";
  return fallback;
}

/** A translator, structurally compatible with the one `useT()` returns. */
type Translate = (path: string, vars?: Record<string, string | number>) => string;

export interface ValidationCopy {
  /** The offending spec field. Untranslated — it is a persisted data key. */
  field: string;
  /** The raw pydantic rule string the backend emitted. */
  rule: string;
  /** Translated explanation, or the backend message verbatim when unmapped. */
  message: string;
}

/**
 * Renders a backend validation error as displayable copy. `campo` stays
 * verbatim (persisted data key); `regla` selects the translated explanation and
 * falls back to the backend's own `mensaje` when the rule is not mapped.
 */
export function validationErrorCopy(
  err: ValidationError,
  t: Translate
): ValidationCopy {
  const rule = err.regla ?? "";
  const key = `domainModels.validation.${rule}`;
  const translated = rule ? t(key) : key;
  return {
    field: err.campo ?? "",
    rule,
    message: translated === key ? err.mensaje ?? "" : translated,
  };
}
