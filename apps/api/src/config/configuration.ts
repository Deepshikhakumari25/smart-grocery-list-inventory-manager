export interface AppConfig {
  nodeEnv: string;
  port: number;
  corsOrigins: string[];
  jwt: {
    accessSecret: string;
    refreshSecret: string;
    accessExpiresIn: string;
    refreshExpiresIn: string;
  };
  redis: {
    enabled: boolean;
    host: string;
    port: number;
    url: string;
  };
  ingest: {
    url: string;
    timeoutMs: number;
    maxReceiptFileBytes: number;
  };
  throttle: {
    ttlMs: number;
    limit: number;
    authLimit: number;
  };
  notifications: {
    evaluateIntervalMs: number;
  };
  smtp: {
    host?: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
    from: string;
  };
  vapid: {
    publicKey?: string;
    privateKey?: string;
    subject: string;
  };
}

export default (): AppConfig => {
  const corsRaw = process.env.CORS_ORIGINS ?? 'http://localhost:3100,http://localhost:3000';
  const redisPort = Number(
    process.env.REDIS_PORT ?? process.env.REDIS_PORT_INTERNAL ?? 6381,
  );

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? process.env.API_PORT ?? 4100),
    corsOrigins: corsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    jwt: {
      accessSecret:
        process.env.JWT_ACCESS_SECRET ?? 'dev_fallback_access_secret_32_chars_min',
      refreshSecret:
        process.env.JWT_REFRESH_SECRET ?? 'dev_fallback_refresh_secret_32_chars_min',
      accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
      refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
    },
    redis: {
      enabled: (process.env.REDIS_ENABLED ?? 'true').toLowerCase() === 'true',
      host: process.env.REDIS_HOST ?? 'localhost',
      port: Number.isFinite(redisPort) ? redisPort : 6381,
      url: process.env.REDIS_URL ?? `redis://localhost:${redisPort}`,
    },
    ingest: {
      url: process.env.INGEST_SERVICE_URL ?? 'http://localhost:8100',
      timeoutMs: Number(process.env.INGEST_TIMEOUT_MS ?? 8000),
      maxReceiptFileBytes: Number(process.env.MAX_RECEIPT_FILE_BYTES ?? 10 * 1024 * 1024),
    },
    throttle: {
      ttlMs: Number(process.env.THROTTLE_TTL_MS ?? 60000),
      limit: Number(process.env.THROTTLE_LIMIT ?? 120),
      authLimit: Number(process.env.AUTH_THROTTLE_LIMIT ?? 20),
    },
    notifications: {
      evaluateIntervalMs: Number(
        process.env.NOTIFICATIONS_EVALUATE_INTERVAL_MS ?? 60 * 60 * 1000,
      ),
    },
    smtp: {
      host: process.env.SMTP_HOST || undefined,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: (process.env.SMTP_SECURE ?? 'false').toLowerCase() === 'true',
      user: process.env.SMTP_USER || undefined,
      pass: process.env.SMTP_PASS || undefined,
      from: process.env.MAIL_FROM ?? 'Smart Grocery <noreply@localhost>',
    },
    vapid: {
      publicKey: process.env.VAPID_PUBLIC_KEY || undefined,
      privateKey: process.env.VAPID_PRIVATE_KEY || undefined,
      subject: process.env.VAPID_SUBJECT ?? 'mailto:admin@localhost',
    },
  };
};
