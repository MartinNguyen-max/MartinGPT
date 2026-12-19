/** An error whose message is safe and useful to show to the user. */
export class UserError extends Error {
  status: 400 | 401 | 402 | 403 | 404 | 409 | 429 | 503;

  constructor(message: string, status: UserError['status'] = 400) {
    super(message);
    this.status = status;
  }
}
