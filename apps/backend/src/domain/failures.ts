// Operation failures describe the refusal, not its HTTP representation.
export class OperationFailure extends Error {
  constructor(
    readonly kind: 'invalid' | 'not-found' | 'conflict',
    readonly code: string,
    message: string,
    readonly fieldErrors?: { field: string; message: string }[],
  ) {
    super(message);
  }
}
