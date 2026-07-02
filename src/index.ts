import type { Plugin, IMAdapter, IMMessage, IMOutgoingMessage } from '@yandu/types';
import axios from 'axios';

export interface TelegramAdapterOptions {
  botToken: string;
  webhookUrl?: string;
}

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
}

interface TelegramMessage {
  message_id: number;
  from?: {
    id: number;
    first_name?: string;
    username?: string;
  };
  chat: {
    id: number;
  };
  text?: string;
  date: number;
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
}

function wrapApiError(err: unknown, prefix: string): Error {
  if (axios.isAxiosError(err)) {
    const status = err.response?.status;
    const detail =
      (err.response?.data as Record<string, string>)?.description || err.message;
    return new Error(`${prefix}: ${detail} (HTTP ${status || 'N/A'})`);
  }
  return err instanceof Error ? err : new Error(String(err));
}

class TelegramAdapter implements IMAdapter {
  name = 'telegram';
  private options: TelegramAdapterOptions;
  private messageHandler?: (msg: IMMessage) => void;

  constructor(options: TelegramAdapterOptions) {
    this.options = options;
  }

  private get apiBase(): string {
    return `https://api.telegram.org/bot${this.options.botToken}`;
  }

  async initialize(): Promise<void> {
    if (this.options.webhookUrl) {
      await this.callApi<boolean>('setWebhook', {
        url: this.options.webhookUrl,
      });
    }
  }

  async send(message: IMOutgoingMessage): Promise<void> {
    await this.callApi<TelegramMessage>('sendMessage', {
      chat_id: message.chatId,
      text: message.content,
    });
  }

  onMessage(handler: (msg: IMMessage) => void): void {
    this.messageHandler = handler;
  }

  handleWebhookUpdate(update: unknown): void {
    const tgUpdate = update as TelegramUpdate;
    const msg = tgUpdate.message;
    if (!msg || !msg.text) {
      return;
    }

    const imMsg: IMMessage = {
      id: String(msg.message_id),
      content: msg.text,
      senderId: msg.from ? String(msg.from.id) : 'unknown',
      senderName: msg.from?.first_name || msg.from?.username,
      chatId: String(msg.chat.id),
      timestamp: new Date(msg.date * 1000).toISOString(),
    };

    this.messageHandler?.(imMsg);
  }

  private async callApi<T>(
    method: string,
    params: Record<string, unknown>
  ): Promise<T> {
    const url = `${this.apiBase}/${method}`;
    try {
      const response = await axios.post<TelegramApiResponse<T>>(url, params);
      const data = response.data;
      if (!data.ok) {
        throw new Error(
          `Telegram API error: ${data.description || 'unknown'} (code: ${data.error_code || 'N/A'})`
        );
      }
      if (data.result === undefined) {
        throw new Error(`Telegram API error: no result for ${method}`);
      }
      return data.result;
    } catch (err) {
      throw wrapApiError(err, 'Telegram API request failed');
    }
  }
}

export default {
  name: '@yandu/plugin-im-telegram',
  version: '1.0.0',
  register(system) {
    const config = system.config;
    const botToken = config.get<string>('im.telegram.botToken');
    if (!botToken) {
      console.warn('[plugin-im-telegram] No botToken configured, skipping registration');
      return;
    }
    const adapter = new TelegramAdapter({ botToken });
    system.capabilities.register(
      { type: 'im', id: adapter.name, name: 'Telegram Bot' },
      adapter
    );
  },
} satisfies Plugin;
