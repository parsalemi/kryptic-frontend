import { Injectable, Inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ENVIRONMENT, Environment } from '../config/env.token';
import { ApiResponse } from '../models/api-response';

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';

/**
 * Thin, typed wrapper around HttpClient.
 * All requests go through the same-origin /api proxy (nginx in Docker,
 * proxy.conf.json in local dev), so the browser never talks to the backend
 * directly and no CORS is involved.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly base: string;

  constructor(
    private readonly http: HttpClient,
    @Inject(ENVIRONMENT) env: Environment,
  ) {
    this.base = env.apiBase;
  }

  request<T>(
    method: HttpMethod,
    path: string,
    body?: unknown,
    options?: Record<string, unknown>,
  ): Observable<ApiResponse<T>> {
    const url = `${this.base}${path}`;
    return this.http.request<ApiResponse<T>>(method, url, {
      ...options,
      body,
      responseType: 'json',
      observe: 'body',
    });
  }

  get<T>(path: string, options?: Record<string, unknown>): Observable<ApiResponse<T>> {
    return this.request<T>('GET', path, undefined, options);
  }

  post<T>(path: string, body: unknown, options?: Record<string, unknown>): Observable<ApiResponse<T>> {
    return this.request<T>('POST', path, body, options);
  }

  delete<T>(path: string, options?: Record<string, unknown>): Observable<ApiResponse<T>> {
    return this.request<T>('DELETE', path, undefined, options);
  }
}
