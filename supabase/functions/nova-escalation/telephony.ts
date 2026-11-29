// Reserved for a future approved telephony adapter. The worker currently dispatches push only.
export interface EmergencyTelephonyProvider {
  submit(request: {
    attemptId: string;
    channel: 'sms' | 'voice';
    recipient: string;
    message: string;
  }): Promise<{ state: 'accepted' | 'failed' | 'unknown'; providerId?: string }>;
}
