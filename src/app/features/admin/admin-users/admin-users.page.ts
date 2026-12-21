import {
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  FormBuilder,
  FormControl,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoPipe } from '@jsverse/transloco';
import { debounceTime, distinctUntilChanged, map } from 'rxjs';
import { AdminService, AdminUser } from '../../../core/services/admin.service';
import { AuthService } from '../../../core/services/auth.service';
import { LanguageService } from '../../../core/services/language.service';
import { LocalNumberPipe } from '../../../core/pipes/local-number.pipe';
import { formatDate } from '../admin-format';

/**
 * `/admin/users` - account management with server-side search and pagination.
 *
 * Search is sent to the backend, so it matches every account in the database
 * rather than only the page that happens to be loaded.
 */
@Component({
  selector: 'app-admin-users',
  standalone: true,
  imports: [ReactiveFormsModule, TranslocoPipe, LocalNumberPipe],
  templateUrl: './admin-users.page.html',
  styleUrl: './admin-users.page.scss',
})
export class AdminUsersPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly admin = inject(AdminService);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly language = inject(LanguageService);

  protected readonly users = signal<AdminUser[]>([]);
  protected readonly userTotal = signal(0);
  protected readonly userOffset = signal(0);
  protected readonly userLimit = 10;
  protected readonly usersLoading = signal(false);
  protected readonly usersError = signal('');
  protected readonly search = signal('');

  protected readonly userPage = computed(
    () => Math.floor(this.userOffset() / this.userLimit) + 1,
  );
  protected readonly userPages = computed(() =>
    Math.max(1, Math.ceil(this.userTotal() / this.userLimit)),
  );
  protected readonly userTotalLabel = computed(() =>
    this.language.formatNumber(this.userTotal()),
  );
  protected readonly userPageLabel = computed(() =>
    this.language.formatNumber(this.userPage()),
  );
  protected readonly userPagesLabel = computed(() =>
    this.language.formatNumber(this.userPages()),
  );

  protected readonly searchControl = new FormControl('', { nonNullable: true });

  protected readonly addUserForm = this.fb.nonNullable.group({
    username: [
      '',
      [Validators.required, Validators.minLength(3), Validators.maxLength(50)],
    ],
    password: ['', [Validators.required, Validators.minLength(8)]],
    role: ['user' as 'user' | 'admin', [Validators.required]],
  });
  protected readonly addUserBusy = signal(false);
  protected readonly addUserError = signal('');
  protected readonly addUserNotice = signal('');

  protected readonly roleBusyId = signal<string | null>(null);
  protected readonly confirmDeleteId = signal<string | null>(null);
  protected readonly deletingId = signal<string | null>(null);
  protected readonly notice = signal('');

  protected readonly keyModalUser = signal<AdminUser | null>(null);
  protected readonly keyDraft = signal('');
  protected readonly keyError = signal('');
  protected readonly keySaving = signal(false);

  protected readonly formatDate = formatDate;

  /** Ignore responses from older requests when the search term changes fast. */
  private usersRequest = 0;

  ngOnInit(): void {
    this.searchControl.valueChanges
      .pipe(
        debounceTime(300),
        map((value) => value.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((term) => {
        this.search.set(term);
        void this.loadUsers(0);
      });

    void this.loadUsers(0);
  }

  // ------------------------------ users ----------------------------------

  private async loadUsers(offset: number): Promise<void> {
    const requestId = ++this.usersRequest;
    this.usersLoading.set(true);
    this.usersError.set('');
    try {
      const page = await this.admin.listUsers(
        this.userLimit,
        Math.max(0, offset),
        this.search(),
      );
      if (requestId !== this.usersRequest) {
        return;
      }
      this.users.set(page.users);
      this.userTotal.set(page.total);
      this.userOffset.set(page.offset);
    } catch (error: unknown) {
      if (requestId === this.usersRequest) {
        this.usersError.set(this.language.errorMessage(error, 'errors.client.usersLoadFailed'));
      }
    } finally {
      if (requestId === this.usersRequest) {
        this.usersLoading.set(false);
      }
    }
  }

  protected refreshUsers(): void {
    void this.loadUsers(this.userOffset());
  }

  protected previousUsers(): void {
    if (this.usersLoading() || this.userOffset() <= 0) {
      return;
    }
    void this.loadUsers(Math.max(0, this.userOffset() - this.userLimit));
  }

  protected nextUsers(): void {
    if (
      this.usersLoading() ||
      this.userOffset() + this.userLimit >= this.userTotal()
    ) {
      return;
    }
    void this.loadUsers(this.userOffset() + this.userLimit);
  }

  protected clearSearch(): void {
    this.searchControl.setValue('');
  }

  protected async addUser(): Promise<void> {
    this.addUserNotice.set('');
    this.addUserError.set('');
    if (this.addUserForm.invalid) {
      this.addUserForm.markAllAsTouched();
      return;
    }

    const { username, password, role } = this.addUserForm.getRawValue();
    this.addUserBusy.set(true);
    try {
      const user = await this.admin.createUser({
        username: username.trim(),
        password,
        role,
      });
      this.addUserForm.reset({ username: '', password: '', role: 'user' });
      this.addUserNotice.set(
        this.language.translate('admin.users.userCreatedNotice', {
          username: user.username,
        }),
      );
      await this.loadUsers(0);
    } catch (error: unknown) {
      this.addUserError.set(this.language.errorMessage(error, 'errors.client.userCreateFailed'));
    } finally {
      this.addUserBusy.set(false);
    }
  }

  protected async toggleRole(user: AdminUser): Promise<void> {
    if (!this.canChangeRole(user)) {
      return;
    }
    const nextRole: 'user' | 'admin' = user.role === 'admin' ? 'user' : 'admin';
    this.usersError.set('');
    this.roleBusyId.set(user.id);
    try {
      const updated = await this.admin.updateRole(user.id, nextRole);
      this.replaceUser(updated);
      const roleLabel = this.language.translate(
        updated.role === 'admin' ? 'admin.users.noticeRoleAdmin' : 'admin.users.noticeRoleUser',
      );
      this.notice.set(
        this.language.translate('admin.users.roleChangedNotice', {
          username: updated.username,
          role: roleLabel,
        }),
      );
    } catch (error: unknown) {
      this.usersError.set(this.language.errorMessage(error, 'errors.client.roleUpdateFailed'));
    } finally {
      this.roleBusyId.set(null);
    }
  }

  /** Only the bootstrap super admin can promote or demote other accounts. */
  protected canChangeRole(user: AdminUser): boolean {
    return (
      this.auth.isSuperAdmin() &&
      user.role !== 'super_admin' &&
      user.id !== this.auth.user()?.id
    );
  }

  protected changeRoleTitle(user: AdminUser): string | null {
    if (user.role === 'super_admin') {
      return this.language.translate('errors.backend.superAdminManaged');
    }
    if (user.id === this.auth.user()?.id) {
      return this.language.translate('errors.backend.cannotChangeOwnRole');
    }
    if (!this.auth.isSuperAdmin()) {
      return this.language.translate('errors.backend.onlySuperAdminChangeRoles');
    }
    return null;
  }

  protected canDelete(user: AdminUser): boolean {
    if (user.role === 'super_admin' || user.id === this.auth.user()?.id) {
      return false;
    }
    return this.auth.isSuperAdmin() || user.role === 'user';
  }

  protected deleteTitle(user: AdminUser): string | null {
    if (user.role === 'super_admin') {
      return this.language.translate('errors.backend.superAdminCannotBeDeleted');
    }
    if (user.id === this.auth.user()?.id) {
      return this.language.translate('errors.backend.cannotDeleteOwnAccount');
    }
    if (!this.auth.isSuperAdmin() && user.role === 'admin') {
      return this.language.translate('errors.backend.onlySuperAdminRemoveAdmins');
    }
    return null;
  }

  protected askDelete(user: AdminUser): void {
    if (!this.canDelete(user)) {
      return;
    }
    this.usersError.set('');
    this.confirmDeleteId.set(user.id);
  }

  protected cancelDelete(): void {
    this.confirmDeleteId.set(null);
  }

  protected async deleteUser(user: AdminUser): Promise<void> {
    this.usersError.set('');
    this.deletingId.set(user.id);
    try {
      await this.admin.deleteUser(user.id);
      this.confirmDeleteId.set(null);
      this.notice.set(
        this.language.translate('admin.users.userDeletedNotice', {
          username: user.username,
        }),
      );

      // Deleting the only row on a later page would leave it empty.
      const nextOffset =
        this.users().length === 1 && this.userOffset() > 0
          ? Math.max(0, this.userOffset() - this.userLimit)
          : this.userOffset();
      await this.loadUsers(nextOffset);
    } catch (error: unknown) {
      this.usersError.set(this.language.errorMessage(error, 'errors.client.userDeleteFailed'));
    } finally {
      this.deletingId.set(null);
    }
  }

  private replaceUser(updated: AdminUser): void {
    this.users.update((list) =>
      list.map((user) => (user.id === updated.id ? updated : user)),
    );
  }

  // --------------------------- public keys -------------------------------

  protected openKeyModal(user: AdminUser): void {
    this.keyError.set('');
    this.keyDraft.set(user.publicKey || '');
    this.keyModalUser.set(user);
  }

  protected closeKeyModal(): void {
    if (this.keySaving()) {
      return;
    }
    this.keyModalUser.set(null);
    this.keyDraft.set('');
    this.keyError.set('');
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.closeKeyModal();
  }

  protected onKeyDraftInput(event: Event): void {
    this.keyDraft.set((event.target as HTMLTextAreaElement).value);
  }

  protected async onKeyFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) {
      return;
    }
    this.keyError.set('');
    try {
      this.keyDraft.set(await file.text());
    } catch {
      this.keyError.set(this.language.translate('admin.users.keyReadFailed'));
    } finally {
      input.value = '';
    }
  }

  protected async savePublicKey(): Promise<void> {
    const user = this.keyModalUser();
    const pem = this.keyDraft().trim();
    this.keyError.set('');
    if (!user) {
      return;
    }
    if (!pem) {
      this.keyError.set(this.language.translate('admin.users.keyPasteFirst'));
      return;
    }

    this.keySaving.set(true);
    try {
      const updated = await this.admin.updatePublicKey(user.id, pem);
      this.replaceUser(updated);
      this.keyModalUser.set(null);
      this.keyDraft.set('');
      this.notice.set(
        this.language.translate('admin.users.publicKeyImportedNotice', {
          username: updated.username,
        }),
      );
    } catch (error: unknown) {
      this.keyError.set(
        this.language.errorMessage(error, 'errors.client.publicKeyImportFailed'),
      );
    } finally {
      this.keySaving.set(false);
    }
  }
}
