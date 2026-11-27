import type { Message, Point, Post, Profile } from './model';

export interface NovaBackend {
  identity: {
    signIn(phone: string): Promise<void>;
    signOut(): Promise<void>;
    profile(): Promise<Profile>;
  };
  sync: { pull(): Promise<unknown>; push(changes: unknown): Promise<void> };
  community: {
    feed(cursor?: string): Promise<{ posts: Post[]; next?: string }>;
    publish(post: Post): Promise<void>;
    report(postId: string): Promise<void>;
    block(userId: string): Promise<void>;
  };
  places: { search(query: string, near?: Point): Promise<{ name: string; address: string; url: string }[]> };
  assistant: {
    respond(history: Message[]): Promise<Message>;
    transcribe(audio: Blob): Promise<string>;
    speak(text: string): Promise<{ url: string }>;
  };
  emergency: {
    requestSms(input: { recipient: string; message: string; idempotencyKey: string }): Promise<{ id: string; state: 'queued' }>;
    requestCall(input: { recipient: string; idempotencyKey: string }): Promise<{ id: string; state: 'queued' }>;
    status(id: string): Promise<'queued' | 'delivered' | 'failed'>;
  };
}
