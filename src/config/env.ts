import { z } from "zod";
import { addressOf, isSenderOnTestDomain, parseTestAllowlist } from "@/modules/auth/email-test-mode";

const optionalString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional(),
);

const optionalSecret = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(8).optional(),
);

const optionalBoolean = z.preprocess(
  (value) => value === "" || value === undefined ? undefined : value === "true" ? true : value === "false" ? false : value,
  z.boolean().optional(),
);

const emailIdentity = z.string().refine((value) => {
  const match = value.trim().match(/^(?:[^<>]+\s*<([^<>]+)>|([^<>\s]+))$/);
  const address = match?.[1] ?? match?.[2];
  return Boolean(address && z.email().safeParse(address.trim()).success);
}, "AUTH_EMAIL_FROM must be an email address or a display name followed by an email address in angle brackets");

/** The exact value of DISCOVERY_FIXTURE_ACK that allows the synthetic fixture provider outside production. */
export const DISCOVERY_FIXTURE_ACK_VALUE = "synthetic-data-not-real-companies";

/** The only database role the Vercel Production runtime may connect as. Owner credentials belong to explicitly authorized migration tooling. */
export const PRODUCTION_RUNTIME_DATABASE_ROLE = "prizm_app";

const postgresUrl = (name: string) => z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().refine(
    (value) => value.startsWith("postgresql://") || value.startsWith("postgres://"),
    `${name} must be a PostgreSQL URL`,
  ).optional(),
);

/** The driver lets query parameters such as `user`, `host` or `options` override the URL's own identity, so only inert ones are accepted. */
const SAFE_RUNTIME_QUERY_PARAMETERS = new Set(["sslmode", "channel_binding", "connect_timeout", "application_name"]);

/** The authority user, or null when the URL is unparseable or carries a query parameter that could change who or where the driver connects. */
function databaseUserOf(connectionString: string): string | null {
  try {
    const url = new URL(connectionString);
    for (const name of url.searchParams.keys()) {
      if (!SAFE_RUNTIME_QUERY_PARAMETERS.has(name.toLowerCase())) return null;
    }
    return decodeURIComponent(url.username) || null;
  } catch {
    return null;
  }
}

export const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    NEXTAUTH_URL: z.url(),
    /** Local, CI, E2E and Preview connection. Ignored by the Production runtime, which uses PRIZM_RUNTIME_DATABASE_URL only. */
    DATABASE_URL: postgresUrl("DATABASE_URL"),
    /** Production runtime connection. Must use the restricted application role and is never overwritten by the Neon integration. */
    PRIZM_RUNTIME_DATABASE_URL: postgresUrl("PRIZM_RUNTIME_DATABASE_URL"),
    AUTH_SECRET: z.string().min(32),
    AUTH_GITHUB_ID: optionalString,
    AUTH_GITHUB_SECRET: optionalSecret,
    AUTH_GOOGLE_ID: optionalString,
    AUTH_GOOGLE_SECRET: optionalSecret,
    PASSWORD_AUTH_ENABLED: optionalBoolean.default(false),
    OAUTH_LOGIN_ENABLED: optionalBoolean.default(true),
    AUTH_EMAIL_PROVIDER: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.enum(["resend", "brevo"]).optional(),
    ),
    RESEND_API_KEY: optionalSecret,
    BREVO_API_KEY: optionalSecret,
    AUTH_EMAIL_FROM: z.preprocess(
      (value) => (value === "" ? undefined : value),
      emailIdentity.optional(),
    ),
    AUTH_EMAIL_REPLY_TO: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.email().optional(),
    ),
    ADMIN_NOTIFICATION_EMAIL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.email().optional(),
    ),
    /** TEST-ONLY email mode (see modules/auth/email-test-mode.ts): allowlisted recipients, resend.dev sender, never in Production. */
    AUTH_EMAIL_TEST_MODE: optionalBoolean.default(false),
    AUTH_EMAIL_TEST_ALLOWLIST: optionalString,
    /** Set by Vercel. Used only to refuse test-only email in a Production environment. */
    VERCEL_ENV: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["production", "preview", "development"]).optional()),
    DEV_AUTH_BYPASS: optionalBoolean.default(false),
    INTEGRATION_ENCRYPTION_KEY: optionalSecret,
    OPENAI_API_KEY: optionalSecret,
    AI_GENERATION_ENABLED: optionalBoolean.default(false),
    OPENAI_MODEL: z.preprocess((value) => value === "" ? undefined : value, z.string().regex(/^[a-zA-Z0-9._-]{1,100}$/).optional()),
    ANTHROPIC_API_KEY: optionalSecret,
    GOOGLE_GENERATIVE_AI_API_KEY: optionalSecret,
    WEBSITE_AUDIT_ENABLED: optionalBoolean.default(false),
    CAMPAIGN_DELIVERY_ENABLED: optionalBoolean.default(false),
    AUDIT_USER_AGENT: z.preprocess((value) => value === "" ? undefined : value, z.string().min(10).max(300).optional()).default("PRIZMDEV/1.0"),
    AUDIT_MAX_RESPONSE_BYTES: z.preprocess((value) => value === "" || value === undefined ? undefined : Number(value), z.number().int().min(100_000).max(2_000_000).optional()).default(2_000_000),
    DISCOVERY_PROVIDER: z.preprocess((value) => value === "" ? undefined : value, z.enum(["none", "overpass", "osm_extract"]).optional()).default("none"),
    /** Comma-separated providers to enable together. Takes precedence over DISCOVERY_PROVIDER. */
    DISCOVERY_PROVIDERS: z.preprocess(
      (value) => value === "" || value === undefined ? undefined : String(value).split(",").map((item) => item.trim()).filter(Boolean),
      z.array(z.enum(["overpass", "osm_extract", "fixture"])).min(1).max(3).optional(),
    ),
    /** Provider id, or a comma-separated list of ids when several providers are enabled. */
    DISCOVERY_TERMS_VERIFIED_FOR: optionalString,
    /** Test-only acknowledgement required before the synthetic fixture provider can be enabled outside production. */
    DISCOVERY_FIXTURE_ACK: optionalString,
    DISCOVERY_USER_AGENT: z.preprocess((value) => value === "" ? undefined : value, z.string().min(20).max(300).optional()),
    OVERPASS_API_URL: z.preprocess((value) => value === "" ? undefined : value, z.url().refine((url) => url.startsWith("https://"), "OVERPASS_API_URL must use https").optional()),
    OSM_EXTRACT_RADIUS_KM: z.preprocess((value) => value === "" || value === undefined ? undefined : Number(value), z.number().min(1).max(50).optional()),
  })
  .superRefine((value, context) => {
    // Runtime database credential. Production fails closed: only the restricted role is accepted and DATABASE_URL (owner) is never a fallback.
    if (value.VERCEL_ENV === "production") {
      if (!value.PRIZM_RUNTIME_DATABASE_URL) {
        context.addIssue({ code: "custom", path: ["PRIZM_RUNTIME_DATABASE_URL"], message: "Production requires PRIZM_RUNTIME_DATABASE_URL and never falls back to DATABASE_URL." });
      } else if (databaseUserOf(value.PRIZM_RUNTIME_DATABASE_URL) !== PRODUCTION_RUNTIME_DATABASE_ROLE) {
        context.addIssue({ code: "custom", path: ["PRIZM_RUNTIME_DATABASE_URL"], message: `Production must connect as the restricted ${PRODUCTION_RUNTIME_DATABASE_ROLE} role.` });
      }
    } else if (!value.DATABASE_URL) {
      context.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "DATABASE_URL is required outside Production." });
    }
    if (value.DEV_AUTH_BYPASS && value.NODE_ENV !== "development") {
      context.addIssue({
        code: "custom",
        path: ["DEV_AUTH_BYPASS"],
        message: "DEV_AUTH_BYPASS is only permitted when NODE_ENV=development.",
      });
    }
    if (value.AI_GENERATION_ENABLED && (!value.OPENAI_API_KEY || !value.OPENAI_MODEL)) {
      context.addIssue({ code: "custom", path: ["AI_GENERATION_ENABLED"], message: "Enabled AI requires an OpenAI key and explicit model." });
    }
    if (value.CAMPAIGN_DELIVERY_ENABLED) {
      context.addIssue({ code: "custom", path: ["CAMPAIGN_DELIVERY_ENABLED"], message: "Campaign delivery has no approved provider adapter in this release." });
    }
    if (value.WEBSITE_AUDIT_ENABLED && (!/(https?:\/\/|@)/.test(value.AUDIT_USER_AGENT) || /\bexample\.(com|org|net)\b/i.test(value.AUDIT_USER_AGENT))) {
      context.addIssue({ code: "custom", path: ["AUDIT_USER_AGENT"], message: "When website audits are enabled, AUDIT_USER_AGENT must identify the crawler with a real contact URL or email address (not an example.com placeholder)." });
    }
    if (value.DISCOVERY_PROVIDERS) {
      const verified = (value.DISCOVERY_TERMS_VERIFIED_FOR ?? "").split(",").map((item) => item.trim());
      for (const id of value.DISCOVERY_PROVIDERS) {
        if (!verified.includes(id)) {
          context.addIssue({ code: "custom", path: ["DISCOVERY_TERMS_VERIFIED_FOR"], message: `DISCOVERY_TERMS_VERIFIED_FOR must list ${id} (comma-separated) only after its usage terms have been read and accepted.` });
        }
      }
      if (value.DISCOVERY_PROVIDERS.includes("overpass") && (!value.DISCOVERY_USER_AGENT || !/(https?:\/\/|@)/.test(value.DISCOVERY_USER_AGENT))) {
        context.addIssue({ code: "custom", path: ["DISCOVERY_USER_AGENT"], message: "DISCOVERY_USER_AGENT must identify this application and include a contact URL or email address." });
      }
      if (value.DISCOVERY_PROVIDERS.includes("fixture")) {
        if (value.NODE_ENV === "production") {
          context.addIssue({ code: "custom", path: ["DISCOVERY_PROVIDERS"], message: "The synthetic fixture provider must never be enabled when NODE_ENV=production (production builds, self-hosted next start, and Vercel Preview or Production)." });
        } else if (value.DISCOVERY_FIXTURE_ACK !== DISCOVERY_FIXTURE_ACK_VALUE) {
          context.addIssue({ code: "custom", path: ["DISCOVERY_FIXTURE_ACK"], message: `The synthetic fixture provider is test-only. Set DISCOVERY_FIXTURE_ACK=${DISCOVERY_FIXTURE_ACK_VALUE} to confirm it serves fake companies.` });
        }
      }
    }
    if (value.DISCOVERY_PROVIDER !== "none" && !value.DISCOVERY_PROVIDERS) {
      if (value.DISCOVERY_TERMS_VERIFIED_FOR !== value.DISCOVERY_PROVIDER) {
        context.addIssue({ code: "custom", path: ["DISCOVERY_TERMS_VERIFIED_FOR"], message: "Set DISCOVERY_TERMS_VERIFIED_FOR to the provider id only after its usage terms have been read and accepted." });
      }
      if (value.DISCOVERY_PROVIDER === "overpass" && (!value.DISCOVERY_USER_AGENT || !/(https?:\/\/|@)/.test(value.DISCOVERY_USER_AGENT))) {
        context.addIssue({ code: "custom", path: ["DISCOVERY_USER_AGENT"], message: "DISCOVERY_USER_AGENT must identify this application and include a contact URL or email address." });
      }
    }
    const pairs = [
      ["AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET"],
      ["AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET"],
    ] as const;

    for (const [idKey, secretKey] of pairs) {
      if (Boolean(value[idKey]) !== Boolean(value[secretKey])) {
        context.addIssue({
          code: "custom",
          path: [idKey],
          message: `${idKey} and ${secretKey} must be configured together`,
        });
      }
    }

    const provider = value.AUTH_EMAIL_PROVIDER ?? "resend";
    const emailConfiguration = [
      value.AUTH_EMAIL_PROVIDER,
      value.RESEND_API_KEY,
      value.BREVO_API_KEY,
      value.AUTH_EMAIL_FROM,
      value.AUTH_EMAIL_REPLY_TO,
      value.ADMIN_NOTIFICATION_EMAIL,
    ];
    const selectedProviderKey = provider === "brevo" ? value.BREVO_API_KEY : value.RESEND_API_KEY;
    if (emailConfiguration.some(Boolean) && (!selectedProviderKey || !value.AUTH_EMAIL_FROM || !value.ADMIN_NOTIFICATION_EMAIL)) {
      context.addIssue({
        code: "custom",
        path: [provider === "brevo" ? "BREVO_API_KEY" : "RESEND_API_KEY"],
        message: `The selected ${provider} email provider key, AUTH_EMAIL_FROM and ADMIN_NOTIFICATION_EMAIL must be configured together`,
      });
    }

    // TEST-ONLY email mode fails closed: any inconsistency stops the server from starting rather than risking a real send.
    const testIssue = (path: string, message: string) => context.addIssue({ code: "custom", path: [path], message });
    const testMode = value.AUTH_EMAIL_TEST_MODE;
    const allowlist = parseTestAllowlist(value.AUTH_EMAIL_TEST_ALLOWLIST);
    if (value.VERCEL_ENV === "production" && (testMode || isSenderOnTestDomain(value.AUTH_EMAIL_FROM))) {
      testIssue("AUTH_EMAIL_TEST_MODE", "TEST-ONLY email mode and the resend.dev test sender are refused in a Production environment.");
    }
    if (testMode) {
      if (provider !== "resend") testIssue("AUTH_EMAIL_PROVIDER", "TEST-ONLY email mode supports only the resend provider.");
      if (!isSenderOnTestDomain(value.AUTH_EMAIL_FROM)) testIssue("AUTH_EMAIL_FROM", "TEST-ONLY email mode requires the resend.dev test sender (onboarding@resend.dev).");
      if (allowlist.length === 0) testIssue("AUTH_EMAIL_TEST_ALLOWLIST", "TEST-ONLY email mode requires at least one allowlisted recipient.");
      if (allowlist.some((entry) => !z.email().safeParse(entry).success)) testIssue("AUTH_EMAIL_TEST_ALLOWLIST", "Every allowlisted recipient must be a valid email address.");
      const admin = addressOf(value.ADMIN_NOTIFICATION_EMAIL);
      if (!admin || !allowlist.includes(admin)) testIssue("ADMIN_NOTIFICATION_EMAIL", "In TEST-ONLY email mode the administrator notification address must be on the allowlist.");
    } else if (isSenderOnTestDomain(value.AUTH_EMAIL_FROM)) {
      testIssue("AUTH_EMAIL_FROM", "The resend.dev test sender may only be used with AUTH_EMAIL_TEST_MODE=true and an allowlist.");
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** The single credential the application runtime connects with. The schema guarantees Production has a restricted-role runtime URL. */
export function resolveRuntimeDatabaseUrl(env: Pick<ServerEnv, "DATABASE_URL" | "PRIZM_RUNTIME_DATABASE_URL" | "VERCEL_ENV">): string {
  // Outside Production only DATABASE_URL counts, so a stray runtime variable in a shell can never redirect E2E, CI or Preview.
  const url = env.VERCEL_ENV === "production" ? env.PRIZM_RUNTIME_DATABASE_URL : env.DATABASE_URL;
  if (!url) throw new Error("Invalid server environment: no runtime database credential is configured");
  return url;
}

export function getServerEnv(source: NodeJS.ProcessEnv = process.env): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const fields = result.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Invalid server environment: ${fields}`);
  }
  return result.data;
}
