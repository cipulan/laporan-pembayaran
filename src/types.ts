export interface WebhookPayload {
  event: string;
  session: string;
  payload: {
    id: string;
    timestamp: number;
    from: string;
    fromMe: boolean;
    body: string;
    hasMedia: boolean;
    mediaUrl?: string;
    media?: any;
    _data?: {
      Info?: {
        SenderAlt?: string;
        [key: string]: any;
      };
      [key: string]: any;
    };
  };
}

export interface UserSession {
  phone: string;
  teacherName?: string;
  lastUpdated: number;
  confirmationPending?: boolean;
  waitingForMedia?: boolean;
  mediaPending?: boolean;
  pendingMessageId?: string;
  pendingHasMedia?: boolean;
  pendingMediaUrl?: string;
  pendingMimeType?: string;
  lastMatchedList?: Array<{
    nama_lengkap: string;
    kelas: string;
    nama_kelas: string;
  }>;
  extractedData?: {
    student_name?: string;
    class_name?: string;
    class_group?: string;
    amount?: number;
    keterangan?: string;
  };
}

export interface PaymentJobData {
  phone: string;
  teacherName?: string;
  messageId: string;
  hasMedia?: boolean;
  mediaUrl?: string;
  extractedData: {
    student_name: string;
    class_name: string;
    class_group: string;
    amount: number;
    keterangan: string;
  };
}
