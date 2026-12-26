/** Expected editorial preconditions are rejections, not broken server functionality. */
export class ActionValidationError extends Error {
  readonly status = 422;
}

export type DuplicateRecipient = { email: string; candidates: { id: string | number; name: string }[] };

export class DuplicateRecipientsError extends ActionValidationError {
  constructor(readonly duplicates: DuplicateRecipient[]) {
    super("Bitte korrigiere die mehrfach verwendeten E-Mail-Adressen. Es wurden keine E-Mails versendet.");
  }
}
