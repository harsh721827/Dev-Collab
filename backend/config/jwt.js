import crypto from 'crypto';

// Runtime-only fallback secret when JWT_SECRET is not configured in env.
// Keeping this in memory avoids hardcoded credentials while keeping tokens
// valid for the lifetime of the server process.
const runtimeSecret = crypto.randomBytes(32).toString('hex');

export function getJwtSecret() {
    return process.env.JWT_SECRET || runtimeSecret;
}
