// The one API surface the screens use. VITE_MOCK=1 swaps in the in-browser mock.
import { http, ApiError } from './http.js';
import { mock } from './mock.js';

export { ApiError };
export const api = import.meta.env.VITE_MOCK === '1' ? mock : http;
export const isKeyMissing = (err) => err instanceof ApiError && err.code === 'key_not_set';
// No connection, or the server took longer than the request's time limit.
export const isOffline = (err) => err instanceof ApiError && err.status === 0;
