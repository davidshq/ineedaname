/** An error whose message is written for the user. Anything else is logged and shown as a general message. */
export class UserError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** What to tell the user about anything thrown while `doing` something. */
export function explain(error: unknown, doing: string): string {
  if (error instanceof UserError) return error.message;
  console.error(`Failed while ${doing}`, error);
  if (error instanceof Error && error.name === 'QuotaExceededError') {
    return "There isn't enough free disk space. Free some up, then try again.";
  }
  return `Something went wrong while ${doing}. Try again, or restart Chrome if it keeps happening.`;
}
