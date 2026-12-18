import {
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  AdminEncryptedMessage,
  AdminService,
} from '../../../core/services/admin.service';
import { copyText } from '../../../core/utils/clipboard';
import { formatDate, messageOf } from '../admin-format';

/**
 * `/admin/messages` - paginated view of stored ciphertext and wrapped keys.
 *
 * The server never has plaintext, so this page only exposes the encrypted
 * envelope and the metadata needed to inspect delivery.
 */
@Component({
  selector: 'app-admin-messages',
  standalone: true,
  templateUrl: './admin-messages.page.html',
  styleUrl: './admin-messages.page.scss',
})
export class AdminMessagesPage implements OnInit, OnDestroy {
  private readonly admin = inject(AdminService);

  protected readonly messages = signal<AdminEncryptedMessage[]>([]);
  protected readonly messageTotal = signal(0);
  protected readonly messageOffset = signal(0);
  protected readonly messageLimit = 20;
  protected readonly messagesLoading = signal(false);
  protected readonly messagesError = signal('');
  protected readonly messagePage = computed(
    () => Math.floor(this.messageOffset() / this.messageLimit) + 1,
  );
  protected readonly messagePages = computed(() =>
    Math.max(1, Math.ceil(this.messageTotal() / this.messageLimit)),
  );

  protected readonly copiedKey = signal('');
  protected readonly copyNotice = signal('');
  protected readonly copyError = signal('');

  protected readonly formatDate = formatDate;

  private copyTimer: ReturnType<typeof setTimeout> | null = null;
  private messagesRequest = 0;

  ngOnInit(): void {
    void this.loadMessages(0);
  }

  ngOnDestroy(): void {
    if (this.copyTimer) {
      clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
  }

  private async loadMessages(offset: number): Promise<void> {
    const requestId = ++this.messagesRequest;
    this.messagesLoading.set(true);
    this.messagesError.set('');
    try {
      const page = await this.admin.listMessages(
        this.messageLimit,
        Math.max(0, offset),
      );
      if (requestId !== this.messagesRequest) {
        return;
      }
      this.messages.set(page.messages);
      this.messageTotal.set(page.total);
      this.messageOffset.set(page.offset);
    } catch (error: unknown) {
      if (requestId === this.messagesRequest) {
        this.messagesError.set(
          messageOf(error, 'Could not load encrypted messages'),
        );
      }
    } finally {
      if (requestId === this.messagesRequest) {
        this.messagesLoading.set(false);
      }
    }
  }

  protected refreshMessages(): void {
    void this.loadMessages(this.messageOffset());
  }

  protected previousMessages(): void {
    if (this.messagesLoading() || this.messageOffset() <= 0) {
      return;
    }
    void this.loadMessages(Math.max(0, this.messageOffset() - this.messageLimit));
  }

  protected nextMessages(): void {
    if (
      this.messagesLoading() ||
      this.messageOffset() + this.messageLimit >= this.messageTotal()
    ) {
      return;
    }
    void this.loadMessages(this.messageOffset() + this.messageLimit);
  }

  protected isCopied(key: string): boolean {
    return this.copiedKey() === key;
  }

  protected async copyCiphertext(message: AdminEncryptedMessage): Promise<void> {
    await this.copyValue(
      `content-${message.id}`,
      message.content,
      'Ciphertext copied to clipboard.',
    );
  }

  protected async copyEnvelope(message: AdminEncryptedMessage): Promise<void> {
    const payload = {
      id: message.id,
      sender_id: message.senderId,
      sender_username: message.senderUsername,
      receiver_id: message.receiverId,
      receiver_username: message.receiverUsername,
      content: message.content,
      session_key: message.sessionKey,
      sender_key: message.senderKey,
      iv: message.iv,
      auth_tag: message.authTag,
      media_id: message.mediaId,
      media_type: message.mediaType,
      media_path: message.mediaPath,
      media_enc_key: message.mediaEncKey,
      is_read: message.isRead,
      is_delivered: message.isDelivered,
      created_at: message.createdAt,
    };
    await this.copyValue(
      `envelope-${message.id}`,
      JSON.stringify(payload, null, 2),
      'Encrypted envelope copied as JSON.',
    );
  }

  private async copyValue(key: string, value: string, notice: string): Promise<void> {
    this.copyNotice.set('');
    this.copyError.set('');
    const ok = await copyText(value);
    if (!ok) {
      this.copyError.set(
        'Could not access the clipboard. Select the text and copy it manually.',
      );
      return;
    }
    this.copiedKey.set(key);
    this.copyNotice.set(notice);
    if (this.copyTimer) {
      clearTimeout(this.copyTimer);
    }
    this.copyTimer = setTimeout(() => {
      this.copiedKey.set('');
      this.copyNotice.set('');
    }, 2500);
  }
}
