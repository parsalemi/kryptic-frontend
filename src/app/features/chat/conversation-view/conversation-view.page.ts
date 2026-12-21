import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
  WritableSignal,
} from '@angular/core';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { filter, Subscription } from 'rxjs';
import { LocalizedError } from '../../../core/i18n/error-translator';
import { AuthService } from '../../../core/services/auth.service';
import { EncryptionService } from '../../../core/services/encryption.service';
import { LanguageService } from '../../../core/services/language.service';
import {
  ATTACHMENT_ACCEPT,
  formatBytes,
  MAX_MEDIA_BYTES,
  MediaService,
  resolveMediaType,
} from '../../../core/services/media.service';
import { MessageService } from '../../../core/services/message.service';
import { ResendService, ResendSourceError } from '../../../core/services/resend.service';
import { SocketService } from '../../../core/services/socket.service';
import { UserService } from '../../../core/services/user.service';
import { ConversationStorageService } from '../../../core/storage/conversation-storage';
import {
  ChatAttachment,
  ChatMessage,
  conversationIdFor,
  decodeMessage,
  DecodedMessage,
  encodeMediaMessage,
  MessageDto,
  MediaType,
  ResendRequestDto,
  SendMessageAck,
  SendMessagePayload,
  SocketMessageEvent,
  UNDECRYPTABLE_TEXT,
} from '../../../core/models/message';
import { PublicUser, User } from '../../../core/models/user';
import { LocalNumberPipe } from '../../../core/pipes/local-number.pipe';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import {
  loadKeyPair,
  removeKeyPair,
  removeLegacyKeyPair,
  saveKeyPair,
} from '../../../core/storage/indexed-db';

/** A file queued in the composer, waiting to be encrypted and sent. */
interface PendingAttachment {
  /** Unique local key used to track the item in the UI. */
  key: string;
  file: File;
  type: MediaType;
  /** Blob URL for image previews; empty for audio and video. */
  previewUrl: string;
}

/** Telegram-like limit on how many files can be queued for one send. */
const MAX_PENDING_FILES = 10;

/**
 * Conversation view page.
 * End-to-end encrypted real-time chat with one other user.
 *
 * Flow:
 *   1. Connect the socket (awaited, so sends never race the handshake).
 *   2. Load our profile + RSA private key from IndexedDB (keyed by user id).
 *   3. Load the recipient's profile and public key.
 *   4. Load and decrypt history.
 *   5. Subscribe to incoming messages + typing + presence.
 *
 * Media attachments are encrypted with a fresh AES key in the browser. The key
 * and IV travel inside the encrypted message envelope; the server only sees
 * opaque ciphertext file bytes.
 *
 * All state is exposed as Angular Signals for reactive rendering.
 */
@Component({
  selector: 'app-conversation-view',
  standalone: true,
  imports: [FormsModule, RouterLink, AvatarComponent, TranslocoPipe, LocalNumberPipe],
  templateUrl: './conversation-view.html',
  styleUrl: './conversation-view.scss',
})
export class ConversationViewPage implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly messageService = inject(MessageService);
  private readonly resendService = inject(ResendService);
  private readonly media = inject(MediaService);
  private readonly socket = inject(SocketService);
  private readonly encryption = inject(EncryptionService);
  private readonly router = inject(Router);
  private readonly conversationStorage = inject(ConversationStorageService);
  private readonly language = inject(LanguageService);

  /** The composer textarea, grown to fit its content as the draft changes. */
  private readonly draftInput = viewChild<ElementRef<HTMLTextAreaElement>>('draftInput');

  private conversationId = '';
  private initToken = 0;
  private currentUser: User | null = null;
  private ownPublicKeyPem = '';
  /** Shared in-flight reload of the local key pair, if any. */
  private ownKeyRefresh: Promise<boolean> | null = null;
  /** Guards async preview refreshes for pending resend requests. */
  private previewToken = 0;
  /** Message ids currently being decrypted, preventing duplicate appends. */
  private readonly incomingInFlight = new Set<string>();
  /** Message ids whose attachment is currently downloading/decrypting. */
  private readonly attachmentInFlight = new Set<string>();
  /** Object URLs created for previews and decrypted attachments. */
  private readonly objectUrls = new Set<string>();
  private readonly subscriptions = new Subscription();
  private socketSubscriptions = new Subscription();
  private typingTimer: ReturnType<typeof setTimeout> | null = null;
  private typingCooldown: ReturnType<typeof setTimeout> | null = null;

  /** The other user's id (from the route). */
  protected readonly otherUserId = signal<string>('');
  /** The current user's id. */
  protected readonly currentUserId = signal<string>('');
  /** The other user's public profile. */
  protected readonly otherUser: WritableSignal<PublicUser | null> = signal<PublicUser | null>(null);
  /** The other user's RSA public key PEM. */
  protected readonly recipientPublicKeyPem = signal<string>('');
  /** Our RSA private key PEM (from IndexedDB). */
  protected readonly privateKeyPem = signal<string>('');
  /** Messages rendered in the thread. */
  protected readonly messages: WritableSignal<ChatMessage[]> = signal<ChatMessage[]>([]);
  /** Whether the initial load is in flight. */
  protected readonly loading: WritableSignal<boolean> = signal<boolean>(true);
  /** The draft message text. */
  protected readonly draft = signal<string>('');
  /** Files queued for the next send, in selection order. */
  protected readonly pendingFiles = signal<PendingAttachment[]>([]);
  /** Validation error for the most recent file selection. */
  protected readonly pendingFileError = signal<string>('');
  /** Whether a message is being sent. */
  protected readonly sending: WritableSignal<boolean> = signal<boolean>(false);
  /** Whether the other user is typing. */
  protected readonly remoteTyping: WritableSignal<boolean> = signal<boolean>(false);
  /** Last error message. */
  protected readonly error: WritableSignal<string> = signal<string>('');
  /** Live socket connection state. */
  protected readonly connected = this.socket.connected;
  /** Last socket connection error. */
  protected readonly connectionError = this.socket.connectionError;

  /** Inline key recovery state shown when this browser has no private key. */
  protected readonly confirmGenerateKey = signal<boolean>(false);
  protected readonly generatingKey = signal<boolean>(false);
  protected readonly keyRecoveryError = signal<string>('');
  protected readonly keyRecoveryNotice = signal<string>('');
  /** Requests I created for unreadable incoming messages, keyed by message id. */
  protected readonly requestedResend = signal<Record<string, ResendRequestDto>>({});
  /** Pending resend requests waiting for me (the sender) to act on. */
  protected readonly pendingOutgoingResend = signal<ResendRequestDto[]>([]);
  /** Preview + recoverability of pending requests in this conversation. */
  protected readonly outgoingPreviews = signal<
    Record<string, { text: string; recoverable: boolean }>
  >({});
  protected readonly requestingResend = signal<boolean>(false);
  protected readonly resendingIds = signal<ReadonlySet<string>>(new Set());
  protected readonly dismissingIds = signal<ReadonlySet<string>>(new Set());
  protected readonly resendError = signal<string>('');

  protected readonly mediaAccept = ATTACHMENT_ACCEPT;

  /** Id of the image currently shown in the full-screen viewer, if any. */
  protected readonly viewerMessageId = signal<string | null>(null);
  /** Every renderable image in the thread, in conversation order. */
  protected readonly viewerImages = computed(() =>
    this.messages().filter(
      (message): message is ChatMessage & { attachment: ChatAttachment } =>
        message.attachment?.type === 'image' && !!message.attachment.url,
    ),
  );
  /** Position of the open image in `viewerImages`, or -1 when closed. */
  protected readonly viewerIndex = computed(() => {
    const messageId = this.viewerMessageId();
    return messageId === null
      ? -1
      : this.viewerImages().findIndex((message) => message.id === messageId);
  });
  /** The image displayed by the viewer. */
  protected readonly viewerImage = computed<ChatAttachment | null>(() => {
    const index = this.viewerIndex();
    return index === -1 ? null : this.viewerImages()[index].attachment;
  });

  /** Incoming messages that could not be decrypted with the current key. */
  protected readonly unreadableIncoming = computed(() =>
    this.messages().filter((message) => !message.isMine && message.decryptionFailed),
  );
  /** Unreadable incoming messages still needing a resend request. */
  protected readonly needsResendIncoming = computed(() =>
    this.unreadableIncoming().filter((message) => {
      const request = this.requestedResend()[message.id];
      return !request || request.status === 'dismissed';
    }),
  );
  /** Unreadable incoming messages the sender has already been asked about. */
  protected readonly pendingIncomingResendCount = computed(
    () =>
      this.unreadableIncoming().filter(
        (message) => this.requestedResend()[message.id]?.status === 'pending',
      ).length,
  );
  /** Pending requests for this conversation's other user to receive a resend. */
  protected readonly pendingOutgoingForConversation = computed(() =>
    this.pendingOutgoingResend().filter(
      (request) => request.requester_id === this.otherUserId(),
    ),
  );
  /** Pending resend requests by message id for the other user in this thread. */
  protected readonly pendingOutgoingByMessage = computed<Record<string, ResendRequestDto>>(() => {
    const map: Record<string, ResendRequestDto> = {};
    for (const request of this.pendingOutgoingForConversation()) {
      map[request.message_id] = request;
    }
    return map;
  });
  /** Pending requests from other users (shown as a shortcut to the inbox). */
  protected readonly pendingOutgoingOther = computed(() =>
    this.pendingOutgoingResend().filter(
      (request) => request.requester_id !== this.otherUserId(),
    ),
  );
  /** Display name for the other participant. */
  protected readonly otherUsername = computed(
    () => this.otherUser()?.username || this.otherUserId(),
  );

  protected readonly pendingIncomingLabel = computed(() => {
    const count = this.pendingIncomingResendCount();
    const name = this.otherUsername() || this.language.translate('chat.view.theSender');
    return this.language.translate(
      count === 1 ? 'chat.view.pendingIncomingOne' : 'chat.view.pendingIncomingMany',
      { count: this.language.formatNumber(count), name },
    );
  });

  protected readonly needsResendHeading = computed(() => {
    const count = this.needsResendIncoming().length;
    const name = this.otherUsername() || this.language.translate('chat.view.thisUser');
    return this.language.translate(
      count === 1 ? 'chat.view.needsResendHeadingOne' : 'chat.view.needsResendHeadingMany',
      { count: this.language.formatNumber(count), name },
    );
  });

  protected readonly askResendPrompt = computed(() => {
    const name = this.otherUsername() || this.language.translate('chat.view.them');
    return this.language.translate('chat.view.askResendPrompt', { name });
  });

  protected readonly askResendAllLabel = computed(() =>
    this.language.translate('chat.view.askResendAll', {
      count: this.language.formatNumber(this.needsResendIncoming().length),
    }),
  );

  protected readonly outgoingUnreadableHeading = computed(() => {
    const name = this.otherUsername() || this.language.translate('chat.view.thisUser');
    return this.language.translate('chat.view.outgoingUnreadable', {
      name,
      count: this.language.formatNumber(this.pendingOutgoingForConversation().length),
    });
  });

  protected readonly outgoingOtherLabel = computed(() => {
    const count = this.pendingOutgoingOther().length;
    return this.language.translate(
      count === 1 ? 'chat.view.outgoingOtherOne' : 'chat.view.outgoingOtherMany',
      { count: this.language.formatNumber(count) },
    );
  });

  protected readonly removeAllLabel = computed(() =>
    this.language.translate('chat.view.removeAllFiles', {
      count: this.language.formatNumber(this.pendingFiles().length),
    }),
  );

  protected readonly connectionErrorText = computed(() => {
    const error = this.connectionError();
    if (!error) {
      return '';
    }
    return this.language.errorMessage(new Error(error), 'errors.client.socketUnknownError');
  });

  /** True when this browser has a usable private key for the account. */
  protected hasPrivateKey(): boolean {
    return !!this.privateKeyPem();
  }

  /** Resend status of the incoming message, if a request exists. */
  protected resendStatusOf(messageId: string): ResendRequestDto['status'] | null {
    return this.requestedResend()[messageId]?.status ?? null;
  }

  constructor() {
    // The field renders at two rows; re-measure once it has been laid out.
    afterNextRender(() => this.resizeDraft());
  }

  async ngOnInit(): Promise<void> {
    // Refresh whenever this route is (re)activated. Angular may reuse the
    // component instance when only the `:userId` param changes.
    this.subscriptions.add(
      this.router.events
        .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
        .subscribe((event) => {
          const userId = this.route.snapshot.paramMap.get('userId');
          if (userId && event.urlAfterRedirects.startsWith(`/conversations/${userId}`)) {
            void this.initConversation(userId);
          }
        }),
    );

    const userId = this.route.snapshot.paramMap.get('userId');
    if (userId) {
      await this.initConversation(userId);
    } else {
      this.error.set(this.language.translate('errors.client.noConversationSelected'));
      this.loading.set(false);
    }
  }

  private async initConversation(userId: string): Promise<void> {
    const token = ++this.initToken;
    this.otherUserId.set(userId);
    this.loading.set(true);
    this.error.set('');
    this.viewerMessageId.set(null);
    this.revokeAllObjectUrls();
    this.clearPendingFiles();
    this.attachmentInFlight.clear();
    this.messages.set([]);
    this.requestedResend.set({});
    this.pendingOutgoingResend.set([]);
    this.requestingResend.set(false);
    this.resendingIds.set(new Set());
    this.dismissingIds.set(new Set());
    this.resendError.set('');
    this.keyRecoveryError.set('');
    this.keyRecoveryNotice.set('');
    this.confirmGenerateKey.set(false);
    this.previewToken++;
    this.outgoingPreviews.set({});

    // Start the socket handshake immediately; it is awaited below.
    const connectPromise = this.socket.connect(this.auth.accessToken);

    try {
      const me = await this.userService.me();
      if (!me) {
        throw new Error('Could not load your profile. Please log in again.');
      }
      if (token !== this.initToken) {
        return;
      }
      this.currentUser = me;
      this.currentUserId.set(me.id);
      this.ownPublicKeyPem = me.publicKey;

      const keyPair = await loadKeyPair(me.id, me.publicKey || undefined);
      this.privateKeyPem.set(keyPair?.privateKeyPem ?? '');

      await connectPromise;
      if (token !== this.initToken) {
        return;
      }

      this.conversationId = conversationIdFor(me.id, userId);
      this.socket.joinConversation(userId);

      const [fetchedPublicKey, otherProfile] = await Promise.all([
        this.userService.getPublicKey(userId).catch(() => ''),
        this.userService.getById(userId).catch(() => null),
      ]);
      if (token !== this.initToken) {
        return;
      }

      this.otherUser.set(otherProfile);
      this.rememberConversation(me.id, userId, otherProfile);
      this.recipientPublicKeyPem.set(
        fetchedPublicKey || otherProfile?.publicKey || '',
      );

      await Promise.all([this.loadHistory(), this.loadResendRequests()]);
      if (token !== this.initToken) {
        return;
      }
      this.setupSocketListeners();
      await this.markHistoryRead();

      this.loading.set(false);
      if (this.route.snapshot.queryParamMap.get('compose') === '1') {
        // Opened from "Type it again" on a resend request: focus the composer.
        setTimeout(() => {
          this.resizeDraft();
          this.draftInput()?.nativeElement.focus();
        });
      }
    } catch (err: unknown) {
      if (token !== this.initToken) {
        return;
      }
      this.error.set(this.language.errorMessage(err, 'errors.client.conversationLoadFailed'));
      this.loading.set(false);
    }
  }

  /** Keep this partner in the conversation list even after messages expire. */
  private rememberConversation(
    userId: string,
    otherUserId: string,
    profile: PublicUser | null,
  ): void {
    this.conversationStorage.save(userId, {
      otherUserId,
      username: profile?.username ?? otherUserId,
      ...(profile?.avatarId ? { avatarId: profile.avatarId } : {}),
    });
  }

  private touchConversation(): void {
    const userId = this.currentUserId();
    const otherUserId = this.otherUserId();
    if (!userId || !otherUserId) {
      return;
    }
    this.rememberConversation(userId, otherUserId, this.otherUser());
  }

  private setupSocketListeners(): void {
    // Route reuse can call initConversation again; replace old listeners.
    this.socketSubscriptions.unsubscribe();
    this.socketSubscriptions = new Subscription();

    this.socketSubscriptions.add(
      this.socket.messageReceived.subscribe((event) => this.handleIncoming(event)),
    );
    this.socketSubscriptions.add(
      this.socket.newMessage.subscribe((event) => this.handleIncoming(event)),
    );
    this.socketSubscriptions.add(
      this.socket.typingStart.subscribe((event) => {
        if (
          event.conversationId === this.conversationId &&
          event.senderId === this.otherUserId()
        ) {
          this.remoteTyping.set(true);
        }
      }),
    );
    this.socketSubscriptions.add(
      this.socket.typingStop.subscribe((event) => {
        if (
          event.conversationId === this.conversationId &&
          event.senderId === this.otherUserId()
        ) {
          this.remoteTyping.set(false);
        }
      }),
    );
    this.socketSubscriptions.add(
      this.socket.presenceUpdate.subscribe((event) => {
        const user = this.otherUser();
        if (user && event.userId === user.id) {
          this.otherUser.set({ ...user, status: event.status });
        }
      }),
    );
    this.socketSubscriptions.add(
      this.socket.messageRead.subscribe((event) => {
        if (event.readerId !== this.otherUserId()) {
          return;
        }
        this.messages.update((messages) =>
          messages.map((message) =>
            message.id === event.messageId ? { ...message, isRead: true } : message,
          ),
        );
      }),
    );
    this.socketSubscriptions.add(
      this.socket.resendRequested.subscribe((request) => this.handleResendRequested(request)),
    );
    this.socketSubscriptions.add(
      this.socket.resendRequestResolved.subscribe((request) => this.handleResendResolved(request)),
    );
  }

  private handleIncoming(event: SocketMessageEvent): void {
    if (event.message.sender_id === this.currentUserId()) {
      return;
    }
    if (event.message.receiver_id !== this.currentUserId()) {
      return;
    }
    void this.addIncoming(event.message);
  }

  private async loadHistory(): Promise<void> {
    const dtos = await this.messageService.getBetween(this.otherUserId(), 50, 0);
    const decrypted = await Promise.all(
      dtos.map(async (dto): Promise<ChatMessage> => {
        const decoded = await this.decryptDto(dto);
        return this.toChatMessage(dto, decoded);
      }),
    );
    decrypted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    this.messages.set(this.dedupe(decrypted));
    this.scrollToBottom();
    this.hydrateAllAttachments();
  }

  private toChatMessage(dto: MessageDto, decoded: DecodedMessage): ChatMessage {
    const attachment: ChatAttachment | undefined = decoded.media
      ? { ...decoded.media, loading: true }
      : undefined;

    return {
      id: dto.id,
      senderId: dto.sender_id,
      text: decoded.text,
      createdAt: dto.created_at,
      isMine: dto.sender_id === this.currentUserId(),
      isRead: dto.is_read,
      ...(decoded.decryptionFailed && { decryptionFailed: true }),
      ...(dto.resent_from_message_id && { isResent: true }),
      ...(attachment !== undefined && { attachment }),
    };
  }

  private async decryptDto(
    dto: MessageDto,
    allowKeyRefresh = false,
  ): Promise<DecodedMessage> {
    const isMine = dto.sender_id === this.currentUserId();
    // Our own messages carry a copy of the session key wrapped with our public
    // key; incoming messages use the copy wrapped for the recipient (us).
    const wrappedSessionKey = isMine ? dto.sender_key : dto.session_key;
    if (!wrappedSessionKey) {
      return { text: UNDECRYPTABLE_TEXT, decryptionFailed: true };
    }

    const decrypted = await this.tryDecrypt(dto, wrappedSessionKey);
    if (decrypted !== null) {
      return decodeMessage(decrypted);
    }

    // A live message may have been encrypted for a key pair that replaced ours
    // in another tab. History loads skip this: old messages are expected to be
    // unreadable after a key change.
    if (allowKeyRefresh && (await this.refreshOwnKeyPair())) {
      const retried = await this.tryDecrypt(dto, wrappedSessionKey);
      if (retried !== null) {
        return decodeMessage(retried);
      }
    }
    return { text: UNDECRYPTABLE_TEXT, decryptionFailed: true };
  }

  private async tryDecrypt(
    dto: MessageDto,
    wrappedSessionKey: string,
  ): Promise<string | null> {
    const privateKeyPem = this.privateKeyPem();
    if (!privateKeyPem) {
      return null;
    }
    try {
      return await this.encryption.decryptMessage(
        dto.content,
        dto.iv,
        dto.auth_tag,
        wrappedSessionKey,
        privateKeyPem,
      );
    } catch {
      return null;
    }
  }

  /**
   * Reload our key pair from IndexedDB after a decrypt failure.
   *
   * Concurrent failures share one request so a burst of messages cannot cause
   * duplicate profile calls.
   *
   * @returns true when a usable private key is now loaded.
   */
  private async refreshOwnKeyPair(): Promise<boolean> {
    if (!this.ownKeyRefresh) {
      this.ownKeyRefresh = this.loadOwnKeyPair().finally(() => {
        this.ownKeyRefresh = null;
      });
    }
    return this.ownKeyRefresh;
  }

  private async loadOwnKeyPair(): Promise<boolean> {
    try {
      const me = await this.userService.me();
      if (!me?.publicKey) {
        return false;
      }
      const keyPair = await loadKeyPair(me.id, me.publicKey);
      if (!keyPair) {
        return false;
      }
      this.privateKeyPem.set(keyPair.privateKeyPem);
      this.ownPublicKeyPem = me.publicKey;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Generate a new key pair inline, save it locally, and publish its public
   * half. If the upload fails the previous local pair is restored so this
   * browser never holds a key the backend does not know about.
   */
  protected async generateNewKeyPair(): Promise<void> {
    if (this.generatingKey() || !this.currentUser) {
      return;
    }
    const me = this.currentUser;
    this.generatingKey.set(true);
    this.keyRecoveryError.set('');
    this.keyRecoveryNotice.set('');

    // Mismatch-tolerant read keeps a stale pair around for rollback.
    const previous = await loadKeyPair(me.id).catch(() => null);
    try {
      const { publicKeyPem, privateKeyPem } = await this.encryption.generateKeyPair();
      await saveKeyPair(me.id, publicKeyPem, privateKeyPem);

      const updated = await this.userService.updateProfile({ public_key: publicKeyPem });
      if (!updated) {
        throw new Error('The server did not return the updated profile.');
      }

      await removeLegacyKeyPair(previous?.publicKeyPem ?? me.publicKey);
      this.currentUser = updated;
      this.auth.setUser(updated);
      this.ownPublicKeyPem = updated.publicKey || publicKeyPem;
      this.privateKeyPem.set(privateKeyPem);
      this.confirmGenerateKey.set(false);
      this.keyRecoveryNotice.set(this.language.translate('chat.view.newKeyPairCreated'));
    } catch (err: unknown) {
      try {
        if (previous) {
          await saveKeyPair(me.id, previous.publicKeyPem, previous.privateKeyPem);
        } else {
          await removeKeyPair(me.id);
        }
      } catch {
        /* best-effort rollback */
      }
      this.privateKeyPem.set(previous?.privateKeyPem ?? '');
      this.keyRecoveryError.set(
        this.language.errorMessage(err, 'errors.client.newKeyPairFailed'),
      );
    } finally {
      this.generatingKey.set(false);
    }
  }

  /* --------------------------- Resend requests --------------------------- */

  /** Load pending sender requests and this recipient's request states. */
  private async loadResendRequests(): Promise<void> {
    try {
      const [pending, requested] = await Promise.all([
        this.messageService.getPendingResendRequests(),
        this.messageService.getRequestedResendRequests(),
      ]);
      this.pendingOutgoingResend.set(pending);
      this.requestedResend.set(
        requested.reduce<Record<string, ResendRequestDto>>((map, request) => {
          map[request.message_id] = request;
          return map;
        }, {}),
      );
      void this.refreshOutgoingPreviews();
    } catch {
      /* The thread still works; requests are retried when reopening. */
    }
  }

  /** Decrypt previews of pending requests so the sender can review them. */
  private async refreshOutgoingPreviews(): Promise<void> {
    const token = ++this.previewToken;
    const requests = this.pendingOutgoingForConversation();
    const privateKeyPem = this.privateKeyPem();
    const previews: Record<string, { text: string; recoverable: boolean }> = {};
    for (const request of requests) {
      const preview = privateKeyPem
        ? await this.resendService.previewOwnCopy(request.message, privateKeyPem)
        : null;
      previews[request.id] =
        preview !== null
          ? { text: preview, recoverable: true }
          : {
              text: 'Cannot recover this message from this browser.',
              recoverable: false,
            };
    }
    if (token === this.previewToken) {
      this.outgoingPreviews.set(previews);
    }
  }

  private handleResendRequested(request: ResendRequestDto): void {
    if (request.sender_id !== this.currentUserId()) {
      return;
    }
    this.upsertPendingOutgoing(request);
  }

  private handleResendResolved(request: ResendRequestDto): void {
    if (request.sender_id === this.currentUserId()) {
      this.removePendingOutgoing(request.id);
    }
    if (request.requester_id === this.currentUserId()) {
      this.requestedResend.update((map) => ({
        ...map,
        [request.message_id]: request,
      }));
    }
  }

  private upsertPendingOutgoing(request: ResendRequestDto): void {
    this.pendingOutgoingResend.update((requests) => {
      const rest = requests.filter(
        (item) => item.id !== request.id && item.message_id !== request.message_id,
      );
      return request.status === 'pending' ? [...rest, request] : rest;
    });
    void this.refreshOutgoingPreviews();
  }

  private removePendingOutgoing(requestId: string): void {
    this.pendingOutgoingResend.update((requests) =>
      requests.filter((item) => item.id !== requestId),
    );
    void this.refreshOutgoingPreviews();
  }

  /** Recipient action: ask the sender to resend one unreadable message. */
  protected async askResend(messageId: string): Promise<void> {
    if (!this.privateKeyPem() || this.requestingResend()) {
      return;
    }
    this.requestingResend.set(true);
    this.resendError.set('');
    try {
      const request = await this.messageService.createResendRequest(messageId);
      this.requestedResend.update((map) => ({ ...map, [messageId]: request }));
    } catch (err: unknown) {
      this.resendError.set(this.language.errorMessage(err, 'errors.client.resendAskFailed'));
    } finally {
      this.requestingResend.set(false);
    }
  }

  /** Recipient action: ask for every unreadable message in this thread. */
  protected async askResendAll(): Promise<void> {
    if (!this.privateKeyPem() || this.requestingResend()) {
      return;
    }
    const targets = this.needsResendIncoming();
    if (targets.length === 0) {
      return;
    }
    this.requestingResend.set(true);
    this.resendError.set('');
    const failures: string[] = [];
    try {
      for (const message of targets) {
        try {
          const request = await this.messageService.createResendRequest(message.id);
          this.requestedResend.update((map) => ({ ...map, [message.id]: request }));
        } catch (err: unknown) {
          failures.push(this.language.errorMessage(err, 'errors.client.resendAskFailed'));
        }
      }
    } finally {
      this.requestingResend.set(false);
    }
    if (failures.length > 0) {
      this.resendError.set(
        failures.length === targets.length
          ? failures[0]
          : this.language.translate('chat.view.partialResendFailure', {
              failed: this.language.formatNumber(failures.length),
              total: this.language.formatNumber(targets.length),
              error: failures[0],
            }),
      );
    }
  }

  /** Sender action: re-encrypt the original message for the recipient's new key. */
  protected async resendRequest(request: ResendRequestDto): Promise<void> {
    if (this.resendingIds().has(request.id)) {
      return;
    }
    this.setBusy(this.resendingIds, request.id, true);
    this.resendError.set('');
    try {
      const result = await this.resendService.resend(
        request,
        this.privateKeyPem(),
        this.ownPublicKeyPem,
      );
      const media = result.decoded.media;
      this.appendMessage({
        id: result.messageId,
        senderId: this.currentUserId(),
        text: result.decoded.text,
        createdAt: result.createdAt,
        isMine: true,
        isRead: false,
        isResent: true,
        ...(media !== undefined && { attachment: { ...media, loading: true } }),
      });
      if (media !== undefined) {
        void this.hydrateAttachment(result.messageId);
      }
      this.removePendingOutgoing(request.id);
      this.touchConversation();
    } catch (err: unknown) {
      if (err instanceof ResendSourceError) {
        this.outgoingPreviews.update((previews) => ({
          ...previews,
          [request.id]: {
            text: 'Cannot recover this message from this browser.',
            recoverable: false,
          },
        }));
        this.resendError.set(this.language.translate('chat.view.unrecoverableHint'));
      } else {
        this.resendError.set(this.language.errorMessage(err, 'errors.client.resendFailed'));
      }
    } finally {
      this.setBusy(this.resendingIds, request.id, false);
    }
  }

  /** Sender action: decline a request without resending. */
  protected async dismissRequest(request: ResendRequestDto): Promise<void> {
    if (this.dismissingIds().has(request.id)) {
      return;
    }
    this.setBusy(this.dismissingIds, request.id, true);
    this.resendError.set('');
    try {
      await this.messageService.dismissResendRequest(request.id);
      this.removePendingOutgoing(request.id);
    } catch (err: unknown) {
      this.resendError.set(this.language.errorMessage(err, 'errors.client.resendDismissFailed'));
    } finally {
      this.setBusy(this.dismissingIds, request.id, false);
    }
  }

  /** Focus the composer so the sender can retype an unrecoverable message. */
  protected typeItAgain(): void {
    this.scrollToBottom();
    setTimeout(() => this.draftInput()?.nativeElement.focus(), 0);
  }

  private setBusy(
    target: WritableSignal<ReadonlySet<string>>,
    id: string,
    busy: boolean,
  ): void {
    target.update((current) => {
      const next = new Set(current);
      if (busy) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  private async markHistoryRead(): Promise<void> {
    const unread = this.messages().filter((message) => !message.isMine && !message.isRead);
    for (const message of unread) {
      try {
        await this.messageService.markRead(message.id);
        this.messageService.markReadSocket(message.id);
        this.messages.update((messages) =>
          messages.map((m) => (m.id === message.id ? { ...m, isRead: true } : m)),
        );
      } catch {
        /* best-effort */
      }
    }
  }

  async send(): Promise<void> {
    const text = this.draft().trim();
    const files = this.pendingFiles();
    if ((!text && files.length === 0) || this.sending()) {
      return;
    }

    this.sending.set(true);
    this.draft.set('');
    this.error.set('');
    this.pendingFileError.set('');
    this.resizeDraftSoon();

    let sentCount = 0;
    let captionSent = false;

    try {
      // The recipient may have generated a new key pair since this
      // conversation was opened. Always encrypt with the key the backend
      // currently holds, otherwise the recipient cannot decrypt the message.
      const publicKey = await this.resolveRecipientPublicKey();
      if (!publicKey) {
        throw new LocalizedError(this.language.translate('chat.view.noPublicKeyToSend'));
      }

      // Retry the connection once if the socket dropped or never came up.
      // Checked before uploading so files are not stored needlessly.
      if (!this.socket.isConnected()) {
        await this.socket.connect(this.auth.accessToken);
      }
      if (!this.socket.isConnected()) {
        throw new Error(
          this.socket.connectionError() ||
            'Chat connection is unavailable. Please refresh and try again.',
        );
      }

      if (files.length === 0) {
        const messageId = await this.sendEncrypted(text, publicKey);
        this.appendMessage({
          id: messageId,
          senderId: this.currentUserId(),
          text,
          createdAt: new Date().toISOString(),
          isMine: true,
          isRead: false,
        });
        this.touchConversation();
        return;
      }

      for (const item of files) {
        // The caption belongs to the first attachment, matching how grouped
        // media reads in other messengers. Each file becomes its own
        // encrypted message so the existing message/media model is unchanged.
        const caption = sentCount === 0 ? text : '';
        const metadata = await this.media.encryptAndUpload(item.file);
        const plaintext = encodeMediaMessage(caption, metadata);
        const messageId = await this.sendEncrypted(plaintext, publicKey, {
          id: metadata.id,
          type: metadata.type,
        });

        const url = item.previewUrl || this.createObjectUrl(item.file);
        this.appendMessage({
          id: messageId,
          senderId: this.currentUserId(),
          text: caption,
          createdAt: new Date().toISOString(),
          isMine: true,
          isRead: false,
          attachment: { ...metadata, url, loading: false },
        });

        sentCount++;
        captionSent = captionSent || caption.length > 0;
      }

      // Every file was sent; the preview URLs now belong to the rendered
      // messages, so drop the queue without revoking them.
      this.pendingFiles.set([]);
      this.touchConversation();
    } catch (err: unknown) {
      // Keep unsent files queued so the user can retry without reselecting.
      if (sentCount > 0) {
        this.pendingFiles.set(files.slice(sentCount));
      }
      if (text && !captionSent) {
        this.draft.set(text);
      }
      this.resizeDraftSoon();
      this.error.set(
        this.language.errorMessage(
          err,
          files.length > 0 ? 'chat.view.sendAttachmentsFailed' : 'errors.client.sendFailed',
        ),
      );
    } finally {
      this.sending.set(false);
    }
  }

  /** Encrypt and send one message, optionally pointing at uploaded media. */
  private async sendEncrypted(
    plaintext: string,
    publicKey: string,
    media?: { id: string; type: MediaType },
  ): Promise<string> {
    const payload = await this.encryption.encryptMessage(
      plaintext,
      publicKey,
      this.ownPublicKeyPem || undefined,
    );

    return this.sendOverSocket({
      receiverId: this.otherUserId(),
      content: payload.content,
      sessionKey: payload.sessionKey,
      ...(payload.senderKey !== undefined && { senderKey: payload.senderKey }),
      iv: payload.iv,
      authTag: payload.authTag,
      ...(media !== undefined && {
        mediaId: media.id,
        mediaType: media.type,
      }),
    });
  }

  /**
   * Fetch the recipient's current public key right before encrypting.
   *
   * Falls back to the key loaded with the conversation when the request fails
   * (the socket send will then surface any real connectivity problem).
   */
  private async resolveRecipientPublicKey(): Promise<string> {
    const otherUserId = this.otherUserId();
    if (otherUserId) {
      try {
        const fresh = await this.userService.getPublicKey(otherUserId);
        if (fresh) {
          this.recipientPublicKeyPem.set(fresh);
          return fresh;
        }
      } catch {
        /* fall back to the cached key */
      }
    }
    return this.recipientPublicKeyPem();
  }

  private sendOverSocket(payload: SendMessagePayload): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error('Message send timed out. Please try again.'));
      }, 15000);

      const callback = (result: SendMessageAck): void => {
        clearTimeout(timeoutId);
        if (result.ok) {
          resolve(result.messageId ?? `local-${Date.now()}`);
        } else {
          reject(new Error(result.error || 'Failed to send message.'));
        }
      };

      try {
        this.socket.sendMessage(payload, callback);
      } catch (err: unknown) {
        clearTimeout(timeoutId);
        reject(err);
      }
    });
  }

  private async addIncoming(dto: MessageDto): Promise<void> {
    // The backend can deliver the same message through both socket events.
    // Guard against processing it twice: two concurrent decrypts race, and the
    // failed result could be appended before the successful retry.
    if (this.messages().some((message) => message.id === dto.id)) {
      return;
    }
    if (this.incomingInFlight.has(dto.id)) {
      return;
    }
    this.incomingInFlight.add(dto.id);

    try {
      const decoded = await this.decryptDto(dto, true);
      const message = this.toChatMessage(dto, decoded);
      this.appendMessage(message);
      this.touchConversation();
      if (message.attachment) {
        void this.hydrateAttachment(message.id);
      }

      try {
        await this.messageService.markRead(dto.id);
        this.messageService.markReadSocket(dto.id);
        this.messages.update((messages) =>
          messages.map((m) => (m.id === dto.id ? { ...m, isRead: true } : m)),
        );
      } catch {
        /* best-effort */
      }
    } finally {
      this.incomingInFlight.delete(dto.id);
    }
  }

  private hydrateAllAttachments(): void {
    for (const message of this.messages()) {
      if (message.attachment && !message.attachment.url && !message.attachment.error) {
        void this.hydrateAttachment(message.id);
      }
    }
  }

  /**
   * Download and decrypt one attachment, then swap its placeholder for a Blob
   * URL. Failures stay visible in the bubble instead of breaking the thread.
   */
  private async hydrateAttachment(messageId: string): Promise<void> {
    if (this.attachmentInFlight.has(messageId)) {
      return;
    }
    const message = this.messages().find((item) => item.id === messageId);
    const attachment = message?.attachment;
    if (!attachment || attachment.url || attachment.error) {
      return;
    }

    this.attachmentInFlight.add(messageId);
    try {
      const blob = await this.media.downloadAndDecrypt(attachment);
      const url = this.createObjectUrl(blob);
      this.patchAttachment(messageId, { url, loading: false });
      this.scrollToBottom();
    } catch {
      this.patchAttachment(messageId, {
        loading: false,
        error: this.language.translate('chat.view.attachmentLoadFailed'),
      });
    } finally {
      this.attachmentInFlight.delete(messageId);
    }
  }

  private patchAttachment(
    messageId: string,
    patch: Partial<ChatAttachment>,
  ): void {
    this.messages.update((messages) =>
      messages.map((message) =>
        message.id === messageId && message.attachment
          ? { ...message, attachment: { ...message.attachment, ...patch } }
          : message,
      ),
    );
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    // Allow selecting the same files again after removing them.
    input.value = '';

    if (files.length === 0) {
      return;
    }

    const errors: string[] = [];
    const accepted: PendingAttachment[] = [];
    const remainingSlots = MAX_PENDING_FILES - this.pendingFiles().length;

    for (const file of files) {
      if (accepted.length >= remainingSlots) {
        errors.push(
          this.language.translate('chat.view.tooManyFiles', {
            max: this.language.formatNumber(MAX_PENDING_FILES),
          }),
        );
        break;
      }

      const type = resolveMediaType(file);
      if (!type) {
        errors.push(
          this.language.translate('chat.view.unsupportedFileType', { name: file.name }),
        );
        continue;
      }
      if (file.size === 0) {
        errors.push(this.language.translate('chat.view.emptyFile', { name: file.name }));
        continue;
      }
      if (file.size > MAX_MEDIA_BYTES) {
        errors.push(
          this.language.translate('chat.view.fileTooLarge', {
            name: file.name,
            max: this.language.localizeNumericText(formatBytes(MAX_MEDIA_BYTES)),
          }),
        );
        continue;
      }

      accepted.push({
        key: crypto.randomUUID(),
        file,
        type,
        previewUrl: type === 'image' ? this.createObjectUrl(file) : '',
      });
    }

    if (accepted.length > 0) {
      this.pendingFiles.update((pending) => [...pending, ...accepted]);
    }
    this.pendingFileError.set(errors.join(' '));
  }

  removePendingFile(key: string): void {
    const item = this.pendingFiles().find((pending) => pending.key === key);
    if (item) {
      this.revokeObjectUrl(item.previewUrl);
    }
    this.pendingFiles.update((pending) =>
      pending.filter((pendingItem) => pendingItem.key !== key),
    );
  }

  clearPendingFiles(): void {
    for (const item of this.pendingFiles()) {
      this.revokeObjectUrl(item.previewUrl);
    }
    this.pendingFiles.set([]);
    this.pendingFileError.set('');
  }

  /** Emoji shown in the composer for a queued attachment. */
  pendingIcon(type: MediaType): string {
    if (type === 'file') {
      return '📄';
    }
    return type === 'image' ? '📷' : type === 'video' ? '🎬' : '🎤';
  }

  private appendMessage(message: ChatMessage): void {
    this.messages.update((messages) => this.dedupe([...messages, message]));
    this.scrollToBottom();
  }

  private dedupe(messages: ChatMessage[]): ChatMessage[] {
    const seen = new Set<string>();
    const result: ChatMessage[] = [];
    for (const message of messages) {
      if (seen.has(message.id)) {
        continue;
      }
      seen.add(message.id);
      result.push(message);
    }
    return result;
  }

  /** Keep the composer height in sync while the draft changes. */
  onDraftInput(): void {
    this.resizeDraft();
    this.onTyping();
  }

  /** Re-measure the composer after a viewport change re-wraps its text. */
  @HostListener('window:resize')
  onViewportResize(): void {
    this.resizeDraft();
  }

  /**
   * Fit the composer to its content, between its two-line minimum and the CSS
   * max-height. A scrollbar only appears once the content passes the cap.
   */
  private resizeDraft(): void {
    const field = this.draftInput()?.nativeElement;
    if (!field) {
      return;
    }

    field.style.height = 'auto';
    field.style.overflowY = 'hidden';

    const style = getComputedStyle(field);
    // `scrollHeight` leaves out the top and bottom borders, so add them back.
    const borders =
      Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth);
    const height = field.scrollHeight + borders;
    const maxHeight = Number.parseFloat(style.maxHeight);
    const capped = Number.isFinite(maxHeight) ? Math.min(height, maxHeight) : height;

    field.style.height = `${capped}px`;
    field.style.overflowY = height > maxHeight ? 'auto' : 'hidden';
  }

  /** Re-measure once Angular has written a programmatic draft change to the field. */
  private resizeDraftSoon(): void {
    setTimeout(() => this.resizeDraft());
  }

  onTyping(): void {
    if (this.typingCooldown) {
      return;
    }
    this.socket.emitTypingStart(this.conversationId, this.otherUserId());
    this.typingCooldown = setTimeout(() => {
      this.typingCooldown = null;
    }, 2000);

    if (this.typingTimer) {
      clearTimeout(this.typingTimer);
    }
    this.typingTimer = setTimeout(() => this.onTypingStop(), 2500);
  }

  onTypingStop(): void {
    if (this.typingTimer) {
      clearTimeout(this.typingTimer);
      this.typingTimer = null;
    }
    this.socket.emitTypingStop(this.conversationId, this.otherUserId());
  }

  onEnter(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.shiftKey) {
      return;
    }
    keyboardEvent.preventDefault();
    void this.send();
  }

  trackById = (_index: number, message: ChatMessage): string => message.id;

  private scrollToBottom(): void {
    setTimeout(() => {
      const element = document.querySelector('.messages');
      if (element) {
        element.scrollTop = element.scrollHeight;
      }
    }, 80);
  }

  goBack(): void {
    void this.router.navigate(['/conversations']);
  }

  formatTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return iso;
    }
    return this.language.localizeNumericText(
      date.toLocaleTimeString(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      }),
    );
  }

  formatFileSize(bytes: number): string {
    return this.language.localizeNumericText(formatBytes(bytes));
  }

  statusClass(status: string): string {
    return `badge ${status}`;
  }

  statusLabel(status: string): string {
    switch (status) {
      case 'online':
        return this.language.translate('chat.status.online');
      case 'busy':
        return this.language.translate('chat.status.busy');
      case 'away':
        return this.language.translate('chat.status.away');
      case 'offline':
        return this.language.translate('chat.status.offline');
      default:
        return status;
    }
  }

  mediaTypeLabel(type: MediaType): string {
    switch (type) {
      case 'image':
        return this.language.translate('chat.view.mediaType.image');
      case 'video':
        return this.language.translate('chat.view.mediaType.video');
      case 'audio':
        return this.language.translate('chat.view.mediaType.audio');
      default:
        return this.language.translate('chat.view.mediaType.file');
    }
  }

  /** Replace the core undecryptable placeholder with a localized label. */
  displayMessageText(message: ChatMessage): string {
    return message.text === UNDECRYPTABLE_TEXT
      ? this.language.translate('chat.view.unableToDecrypt')
      : message.text;
  }

  /** Translate core fallback preview labels while leaving real plaintext as-is. */
  previewText(text: string): string {
    switch (text) {
      case 'Encrypted message':
        return this.language.translate('chat.list.previewEncrypted');
      case '📷 Photo':
        return this.language.translate('chat.list.previewPhoto');
      case '🎬 Video':
        return this.language.translate('chat.list.previewVideo');
      case '🎤 Audio':
        return this.language.translate('chat.list.previewAudio');
      case '📄 File':
        return this.language.translate('chat.list.previewFile');
      case 'Cannot recover this message from this browser.':
        return this.language.translate('errors.client.messageUnrecoverable');
      default:
        return text;
    }
  }

  /** Open the full-screen image viewer on the clicked message. */
  openImageViewer(messageId: string): void {
    if (
      this.viewerImages().some((message) => message.id === messageId)
    ) {
      this.viewerMessageId.set(messageId);
    }
  }

  closeImageViewer(): void {
    this.viewerMessageId.set(null);
  }

  showPreviousImage(): void {
    this.stepImageViewer(-1);
  }

  showNextImage(): void {
    this.stepImageViewer(1);
  }

  /** Move through images without wrapping past either end. */
  private stepImageViewer(delta: number): void {
    const images = this.viewerImages();
    const index = this.viewerIndex();
    if (index === -1) {
      return;
    }
    const next = index + delta;
    if (next >= 0 && next < images.length) {
      this.viewerMessageId.set(images[next].id);
    }
  }

  @HostListener('document:keydown', ['$event'])
  onViewerKeydown(event: KeyboardEvent): void {
    if (this.viewerMessageId() === null) {
      return;
    }
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        this.closeImageViewer();
        break;
      case 'ArrowLeft':
        event.preventDefault();
        this.showPreviousImage();
        break;
      case 'ArrowRight':
        event.preventDefault();
        this.showNextImage();
        break;
      default:
        break;
    }
  }

  private createObjectUrl(blob: Blob): string {
    const url = URL.createObjectURL(blob);
    this.objectUrls.add(url);
    return url;
  }

  private revokeObjectUrl(url: string | undefined): void {
    if (!url) {
      return;
    }
    if (this.objectUrls.delete(url)) {
      URL.revokeObjectURL(url);
    }
  }

  private revokeAllObjectUrls(): void {
    for (const url of this.objectUrls) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls.clear();
  }

  ngOnDestroy(): void {
    this.initToken++;
    this.viewerMessageId.set(null);
    this.subscriptions.unsubscribe();
    this.socketSubscriptions.unsubscribe();
    this.revokeAllObjectUrls();
    this.clearPendingFiles();
    if (this.typingTimer) {
      clearTimeout(this.typingTimer);
    }
    if (this.typingCooldown) {
      clearTimeout(this.typingCooldown);
    }
    if (this.socket.isConnected()) {
      this.socket.emitTypingStop(this.conversationId, this.otherUserId());
    }
  }
}
