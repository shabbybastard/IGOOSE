/**
 * Errors and answers that the page can say in its own language. The text an
 * error or a console line carries is always English, made here from the
 * English dictionary, so the two cannot drift apart.
 */
import { ENGLISH } from '../i18n/i18n';
import { type MessageRef, render } from '../i18n/message';
import { type ErrorKind, SphereError, errorRef } from '../protocol/errors';

/** The English for a message, as the console and the session log show it. */
export const english = (ref: MessageRef): string => render(ENGLISH.t, ref);

/** An error raised here, in the app, with its message. */
export function appError(kind: ErrorKind, ref: MessageRef, cause?: unknown): SphereError {
  return new SphereError(kind, english(ref), cause, ref);
}

export { errorRef };
