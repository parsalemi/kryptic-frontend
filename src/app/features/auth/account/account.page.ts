import { Component, inject, OnDestroy, OnInit, signal, WritableSignal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, NavigationEnd } from '@angular/router';
import { filter, Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { UserService } from '../../../core/services/user.service';
import { User } from '../../../core/models/user';
import {
  loadKeyPair,
  removeKeyPair,
  removeLegacyKeyPair,
  saveKeyPair,
} from '../../../core/storage/indexed-db';

/**
 * Account page — shows and edits the authenticated user's profile.
 *
 * All state is exposed as Angular Signals for reactive rendering:
 *   - user      - cached profile from AuthService (set during login)
 *   - loading   - whether a request is in flight
 *   - error     - last error message
 *   - saving    - whether the save request is in flight
 *   - editing   - whether the form is in edit mode
 *
 * Subscribes to router NavigationEnd events so the page always refreshes when
 * navigated to (Angular's default route reuse strategy would otherwise skip
 * ngOnInit on repeat visits).
 */
@Component({
  selector: 'app-account',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './account.html',
  styleUrl: './account.scss',
})
export class AccountPage implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly encryption = inject(EncryptionService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  private readonly routerSub = new Subscription();

  protected readonly form = this.fb.group({
    username: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(50)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.minLength(8)]],
  });

  /** Reactive user profile. Populated from AuthService signal or backend. */
  protected readonly user: WritableSignal<User | null> = signal<User | null>(null);
  /** Reactive loading state. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(false);
  /** Reactive error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');
  /** Reactive saving state. */
  protected readonly saving: WritableSignal<boolean> = signal<boolean>(false);
  /** Reactive editing state. */
  protected readonly editing: WritableSignal<boolean> = signal<boolean>(false);

  /** Whether this browser holds the private key matching the backend key. */
  protected readonly keyPresent: WritableSignal<boolean> = signal<boolean>(false);
  /** SHA-256 fingerprint of the backend public key (grouped hex). */
  protected readonly keyFingerprint: WritableSignal<string> = signal<string>('');
  /** Whether a new key pair is being generated/uploaded. */
  protected readonly regeneratingKey: WritableSignal<boolean> = signal<boolean>(false);
  /** Whether the destructive confirmation is showing. */
  protected readonly confirmRegenerate: WritableSignal<boolean> = signal<boolean>(false);
  /** Success message for key operations. */
  protected readonly keyNotice: WritableSignal<string> = signal<string>('');
  /** Error message for key operations. */
  protected readonly keyError: WritableSignal<string> = signal<string>('');

  async ngOnInit(): Promise<void> {
    // Always refresh when this route is activated (handles route reuse).
    this.routerSub.add(
      this.router.events
        .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
        .subscribe(() => {
          void this.loadAccount();
        }),
    );

    await this.loadAccount();
  }

  async loadAccount(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      // Always fetch from the backend: another device may have replaced this
      // account's public key, and the cached profile would then claim this
      // browser still holds the matching private key.
      const user = (await this.userService.me()) ?? this.auth.user();
      if (!user) {
        throw new Error('No user data available. Please log in again.');
      }
      this.user.set(user);
      this.form.patchValue({
        username: user.username,
        email: user.email,
        password: '',
      });
      await this.refreshKeyStatus(user);
    } catch (err: unknown) {
      this.error.set(
        err instanceof Error ? err.message : 'Unable to load account. Please log in again.',
      );
      if (err instanceof Error && err.message.includes('401')) {
        await this.auth.logout().catch(() => {
          /* best-effort */
        });
        await this.router.navigateByUrl('/login');
      }
    } finally {
      this.loading.set(false);
    }
  }

  async updateProfile(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      const username = this.form.value.username?.trim();
      const email = this.form.value.email?.trim();
      const password = this.form.value.password?.trim();

      const updated = await this.userService.updateProfile({
        ...(username ? { username } : {}),
        ...(email ? { email } : {}),
        ...(password ? { password } : {}),
      });

      if (!updated) {
        throw new Error('Profile update returned no user.');
      }

      this.user.set(updated);
      this.auth.setUser(updated);
      this.form.patchValue({
        username: updated.username,
        email: updated.email,
        password: '',
      });
      this.editing.set(false);
    } catch (err: unknown) {
      this.error.set(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      this.saving.set(false);
    }
  }

  async logout(): Promise<void> {
    await this.auth.logout().catch(() => {
      /* best-effort */
    });
    await this.router.navigateByUrl('/login');
  }

  /**
   * Recompute whether this browser can read the user's messages.
   *
   * A pair only counts as present when its public half matches the key the
   * backend holds for the account; a stale pair from an old install would
   * otherwise silently fail to decrypt everything.
   */
  private async refreshKeyStatus(user: User): Promise<void> {
    this.keyFingerprint.set(await this.encryption.fingerprint(user.publicKey));
    if (!user.publicKey) {
      this.keyPresent.set(false);
      return;
    }
    const pair = await loadKeyPair(user.id, user.publicKey);
    this.keyPresent.set(!!pair);
  }

  /**
   * Replace the account's encryption key pair.
   *
   * The private key is written locally first, then the public key is uploaded.
   * If the upload fails the previous pair is restored, so the browser and the
   * backend never disagree about which key is in use. Old messages were
   * encrypted for the previous public key and cannot be recovered.
   */
  async regenerateKeyPair(): Promise<void> {
    const user = this.user();
    if (!user || this.regeneratingKey()) {
      return;
    }

    this.regeneratingKey.set(true);
    this.keyError.set('');
    this.keyNotice.set('');

    // Mismatch-tolerant read: keeps a stale pair around so it can be restored
    // if the upload fails.
    const previous = await loadKeyPair(user.id);

    try {
      const { publicKeyPem, privateKeyPem } = await this.encryption.generateKeyPair();
      await saveKeyPair(user.id, publicKeyPem, privateKeyPem);

      const updated = await this.userService.updateProfile({ public_key: publicKeyPem });
      if (!updated) {
        throw new Error('The server did not return the updated profile.');
      }

      // The new per-user record stays; only the obsolete single-user record is
      // removed (when it held this account's old key).
      await removeLegacyKeyPair(previous?.publicKeyPem ?? user.publicKey);

      this.user.set(updated);
      this.auth.setUser(updated);
      this.keyPresent.set(true);
      this.confirmRegenerate.set(false);
      this.keyNotice.set(
        'New key pair created and published. Messages sent before this change can no longer be decrypted.',
      );
      await this.refreshKeyStatus(updated);
    } catch (err: unknown) {
      // Roll back the local pair so it stays in sync with the backend key.
      try {
        if (previous) {
          await saveKeyPair(user.id, previous.publicKeyPem, previous.privateKeyPem);
        } else {
          await removeKeyPair(user.id);
        }
      } catch {
        /* best-effort rollback */
      }
      this.keyError.set(
        err instanceof Error ? err.message : 'Failed to create a new key pair.',
      );
      await this.refreshKeyStatus(user);
    } finally {
      this.regeneratingKey.set(false);
    }
  }

  requestRegenerate(): void {
    this.keyError.set('');
    this.keyNotice.set('');
    this.confirmRegenerate.set(true);
  }

  cancelRegenerate(): void {
    this.confirmRegenerate.set(false);
  }

  statusClass(status: string): string {
    return 'badge ' + status;
  }

  toggleEdit(): void {
    this.editing.set(!this.editing());
    if (!this.editing()) {
      this.form.patchValue({
        username: this.user()?.username,
        email: this.user()?.email,
        password: '',
      });
    }
  }

  ngOnDestroy(): void {
    this.routerSub.unsubscribe();
  }
}
