/**
 * Standard envelope used by every backend response.
 * See src/types/index.ts and the controllers in kryptic-backend.
 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

export function extractData<T>(response: ApiResponse<T>): T {
  if (!response.success) {
    throw new Error(response.error || response.message || 'Request failed');
  }
  return response.data as T;
}
