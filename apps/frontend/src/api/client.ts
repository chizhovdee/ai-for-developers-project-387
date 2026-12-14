import { client } from '@calendar/api-client/client';
import type { ApiError } from '@calendar/api-client';

// Generated throwing options otherwise throw only the response body. Preserve
// HTTP evidence: a domain-looking body on a 5xx must not unlock a write attempt.
export class HttpFailure extends Error implements ApiError {
  code: string;
  fieldErrors?: ApiError['fieldErrors'];
  constructor(
    readonly status: number,
    body: unknown,
  ) {
    const error = body as Partial<ApiError> | undefined;
    super(typeof error?.message === 'string' ? error.message : 'Не удалось выполнить запрос');
    this.code = typeof error?.code === 'string' ? error.code : 'HTTP_ERROR';
    this.fieldErrors = error?.fieldErrors;
  }
}
client.interceptors.error.use((error, response) =>
  response ? new HttpFailure(response.status, error) : error,
);

export const apiOptions = () => ({ baseUrl: window.location.origin });
export const apiFailure = (error: unknown) => (error instanceof HttpFailure ? error : undefined);
