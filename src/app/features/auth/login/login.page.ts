import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { UserService } from '../../../core/services/user.service';
import { User } from '../../../core/models/user';
import { loadKeyPair, saveKeyPair } from '../../../core/storage/indexed-db';

/**
 * Login page.
 *
 * State is exposed as Angular Signals so templates update reactively.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class LoginPage {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly encryption = inject(EncryptionService);
  private readonly router = inject(Router);

  protected readonly form = this.fb.group({
    identifier: ['', [Validators.required]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  protected readonly error = signal<string>('');
  protected readonly loading = signal<boolean>(false);

  async submit(): Promise<void> {
    this.error.set('');
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    try {
      const { user } = await this.auth.login({
        identifier: this.form.value.identifier!.trim(),
        password: this.form.value.password!,
      });
      await this.ensureEncryptionKey(user);
      await this.router.navigate(['/account']);
    } catch (err: unknown) {
      this.error.set(err instanceof Error ? err.message : 'Login failed. Please try again.');
    } finally {
      this.loading.set(false);
    }
  }

  /**
   * Make sure this browser has a key pair and that the backend knows the
   * matching public key.
   *
   * Accounts created before keys were sent may have no public key, which would
   * make them unreachable ("recipient has no public key"). We reuse a key pair
   * already stored in IndexedDB, or generate one for a brand-new device/legacy
   * account, then publish the public half.
   */
  private async ensureEncryptionKey(user: User): Promise<void> {
    try {
      if (user.publicKey) {
        // Migrates a legacy single-user IndexedDB record when it matches.
        await loadKeyPair(user.id, user.publicKey);
        return;
      }

      let keyPair = await loadKeyPair(user.id);
      if (!keyPair) {
        const generated = await this.encryption.generateKeyPair();
        await saveKeyPair(user.id, generated.publicKeyPem, generated.privateKeyPem);
        keyPair = {
          id: user.id,
          publicKeyPem: generated.publicKeyPem,
          privateKeyPem: generated.privateKeyPem,
        };
      }

      const updated = await this.userService.updateProfile({
        public_key: keyPair.publicKeyPem,
      });
      if (updated) {
        this.auth.setUser(updated);
      }
    } catch {
      // Non-fatal: the user can still browse. Sending to them reports a clear
      // error until their public key is registered.
    }
  }
}
