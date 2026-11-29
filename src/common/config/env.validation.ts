/**
 * @fileoverview Startup validation of environment variables.
 *
 * The app refuses to boot when security-critical settings are missing or weak,
 * instead of silently falling back to a default. Passed to
 * `ConfigModule.forRoot({ validate })` so it runs before any module starts.
 * @module common/config/env.validation
 */

/** Minimum length for JWT signing secrets. */
const MIN_SECRET_LENGTH = 32;

/** Fragments found in placeholder values (e.g. copied from .env.example). */
const PLACEHOLDER_FRAGMENTS = [
  'replace-with',
  'fallback',
  'change-in-production',
  'changeme',
  'yourpassword',
  'yoursecret',
];

/**
 * Checks one JWT secret and returns a list of problems (empty when fine).
 *
 * @param name - Environment variable name, used in messages
 * @param value - The configured value
 */
function checkSecret(name: string, value: string | undefined): string[] {
  if (!value) return [`${name} is not set`];
  const problems: string[] = [];
  if (value.length < MIN_SECRET_LENGTH) {
    problems.push(`${name} must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  const lower = value.toLowerCase();
  if (PLACEHOLDER_FRAGMENTS.some((p) => lower.includes(p))) {
    problems.push(`${name} still looks like a placeholder — generate a real one`);
  }
  return problems;
}

/**
 * Validates the environment. Throws one error listing every problem found.
 *
 * @param env - Raw environment variables (process.env merged with .env)
 * @returns The same environment, unchanged, when valid
 * @throws {Error} If DATABASE_URL or either JWT secret is missing or weak, or
 * the two JWT secrets are identical
 *
 * @example
 * ```ts
 * ConfigModule.forRoot({ validate: validateEnv });
 * ```
 */
export function validateEnv(
  env: Record<string, unknown>,
): Record<string, unknown> {
  const get = (k: string) =>
    typeof env[k] === 'string' ? (env[k] as string).trim() : undefined;

  const problems: string[] = [];

  if (!get('DATABASE_URL')) problems.push('DATABASE_URL is not set');

  problems.push(...checkSecret('JWT_SECRET', get('JWT_SECRET')));
  problems.push(...checkSecret('JWT_REFRESH_SECRET', get('JWT_REFRESH_SECRET')));

  if (
    get('JWT_SECRET') &&
    get('JWT_SECRET') === get('JWT_REFRESH_SECRET')
  ) {
    problems.push(
      'JWT_SECRET and JWT_REFRESH_SECRET must be different values',
    );
  }

  if (problems.length > 0) {
    throw new Error(
      'Invalid environment configuration:\n - ' +
        problems.join('\n - ') +
        '\nGenerate secrets with: openssl rand -base64 48',
    );
  }

  return env;
}
