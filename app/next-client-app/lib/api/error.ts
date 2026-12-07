export class ApiError extends Error {
  status: number;
  /** The parsed JSON error body, when the API sent one. */
  data?: unknown;
  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}
