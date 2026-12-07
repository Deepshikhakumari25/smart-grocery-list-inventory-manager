import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailResult {
  delivered: boolean;
  /** Machine-readable reason when not delivered — never contains secrets/PII. */
  reason?: string;
}

/**
 * SMTP email adapter. Fully env-driven; when SMTP credentials are absent the
 * adapter reports itself disabled and callers record a SKIPPED delivery with
 * the reason — we never claim delivery without provider confirmation.
 */
@Injectable()
export class EmailAdapter {
  private readonly logger = new Logger(EmailAdapter.name);
  private transporter: Transporter | null = null;
  private readonly from: string;
  readonly enabled: boolean;
  readonly disabledReason?: string;

  constructor(private readonly configService: ConfigService) {
    const smtp = this.configService.get<{
      host?: string;
      port: number;
      secure: boolean;
      user?: string;
      pass?: string;
      from: string;
    }>('smtp') ?? { port: 587, secure: false, from: 'Smart Grocery <noreply@localhost>' };

    this.from = smtp.from;

    if (!smtp.host) {
      this.enabled = false;
      this.disabledReason = 'SMTP_HOST not configured';
      this.logger.warn(`Email delivery disabled: ${this.disabledReason}`);
      return;
    }

    try {
      this.transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
      });
      this.enabled = true;
      this.logger.log(`Email adapter configured via SMTP ${smtp.host}:${smtp.port}`);
    } catch (err) {
      this.enabled = false;
      this.disabledReason = `SMTP transport init failed: ${
        err instanceof Error ? err.message : String(err)
      }`;
      this.logger.warn(`Email delivery disabled: ${this.disabledReason}`);
    }
  }

  async send(message: EmailMessage): Promise<EmailResult> {
    if (!this.enabled || !this.transporter) {
      return { delivered: false, reason: this.disabledReason ?? 'email_disabled' };
    }
    try {
      const info = await this.transporter.sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
      // Only mark delivered when the SMTP server accepted the message.
      if (info.accepted && info.accepted.length > 0) {
        return { delivered: true };
      }
      return { delivered: false, reason: 'smtp_rejected' };
    } catch (err) {
      // Do not log the raw error — it can embed credentials/server details.
      const code = (err as { code?: string })?.code;
      this.logger.warn(`Email send failed for recipient (code=${code ?? 'unknown'})`);
      return { delivered: false, reason: `smtp_error:${code ?? 'unknown'}` };
    }
  }
}
