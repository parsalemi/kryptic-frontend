import { Injectable, Inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ENVIRONMENT, Environment } from '../config/env.token';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';

/**
 * Typed wrapper around HttpClient.
 * Returns the raw response body. The kryptic backend does NOT wrap responses
 * in a { success, data } envelope for most endpoints, so we do not assume
 * an ApiResponse shape here. Each service extracts the fields it needs.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly base: string;

  constructor(private readonly http: HttpClient, @Inject(ENVIRONMENT) env: Environment) {
    this.base = env.apiBase;
  }

  request<T>(
    method: HttpMethod,
    path: string,
    body?: unknown,
    options?: Record<string, unknown>,
  ): Observable<T> {
    return this.http.request<T>(method, `${this.base}${path}`, {
      ...options,
      body,
      responseType: 'json',
      observe: 'body',
    });
  }

  get<T>(path: string, options?: Record<string, unknown>): Observable<T> {
    return this.request<T>('GET', path, undefined, options);
  }

  /** GET a raw binary response (encrypted media downloads). */
  getBinary(path: string, options?: Record<string, unknown>): Observable<ArrayBuffer> {
    return this.http.get(`${this.base}${path}`, {
      ...options,
      responseType: 'arraybuffer',
      observe: 'body',
    });
  }

  post<T>(path: string, body: unknown, options?: Record<string, unknown>): Observable<T> {
    return this.request<T>('POST', path, body, options);
  }

  /** POST a raw binary body and parse a JSON response (encrypted media uploads). */
  postBinary<T>(
    path: string,
    body: ArrayBuffer,
    options?: Record<string, unknown>,
  ): Observable<T> {
    return this.http.request<T>('POST', `${this.base}${path}`, {
      ...options,
      body,
      responseType: 'json',
      observe: 'body',
    });
  }

  put<T>(path: string, body: unknown, options?: Record<string, unknown>): Observable<T> {
    return this.request<T>('PUT', path, body, options);
  }

  delete<T>(path: string, options?: Record<string, unknown>): Observable<T> {
    return this.request<T>('DELETE', path, undefined, options);
  }
}
