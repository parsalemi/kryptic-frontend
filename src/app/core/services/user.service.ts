import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { ApiResponse } from '../models/api-response';

/**
 * User-related API: own profile.
 */
@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly api = inject(ApiService);

  /** Own profile (GET /users/me). */
  async me(): Promise<any> {
    const response = await firstValueFrom(this.api.get<any>('/users/me'));
    return extractData(response);
  }
}

function extractData(response: ApiResponse): any {
  if (!response.success) {
    throw new Error(response.error || response.message || 'Request failed');
  }
  return response.data;
}
