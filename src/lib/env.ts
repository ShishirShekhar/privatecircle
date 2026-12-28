import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_ORIGIN: z.string().url().default("http://localhost:3000"),
  APP_SESSION_SECRET: z.string().min(32).optional(),
  CODE_FINGERPRINT_KEY: z.string().min(32).optional(),
  DATABASE_URL: z.string().url().optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  GOOGLE_REDIRECT_URI: z.string().url().default("http://localhost:3000/auth/google/callback"),
  EMAIL_FROM: z.string().default("PrivateCircle <noreply@example.com>"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_OUTBOX_KEY: z.string().optional(),
  SYNAPSE_INTERNAL_URL: z.string().url().optional(),
  SYNAPSE_ADMIN_TOKEN: z.string().optional(),
  SYNAPSE_SERVER_NAME: z.string().min(1).max(255).default("localhost"),
  SYNAPSE_REGISTRATION_SHARED_SECRET: z.string().min(32).optional(),
  MATRIX_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  MATRIX_TOKEN_ENCRYPTION_KEY_ID: z.string().min(1).max(32).default("v1"),
  GATEWAY_SIGNING_SECRET: z.string().min(32).optional(),
  GATEWAY_PORT: z.coerce.number().int().positive().default(4100),
  GATEWAY_PUBLIC_ORIGIN: z.string().url().default("http://localhost:4100"),
});

export const env = schema.parse(process.env);

export function requireEnv<K extends keyof typeof env>(...keys: K[]): Pick<typeof env, K> {
  const missing = keys.filter((key) => !env[key]);
  if (missing.length) throw new Error(`Missing required environment values: ${missing.join(", ")}`);
  return env as Pick<typeof env, K>;
}
