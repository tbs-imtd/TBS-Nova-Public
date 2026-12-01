/**
 * Extracts initials from a user's name, username, or email.
 * Returns up to 2 characters (first and last name initials, or a single initial).
 *
 * Priority: name > username > email (local part before @)
 *
 * This is primarily used for avatar fallbacks (e.g., collapsed sidebar user icon).
 */
export function getInitials(name?: string, username?: string, email?: string): string {
  // Use the first available source: name, username, or the email local part.
  const source = name || username || email?.split('@')[0] || '';

  // Trim and split by whitespace to get name parts.
  const parts = source.trim().split(/\s+/);

  // If we have multiple parts (e.g., "John Doe"), use first and last initials.
  if (parts.length >= 2 && parts[0].length > 0 && parts[parts.length - 1].length > 0) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  // Single name or username: use just the first character.
  if (source.length > 0) {
    return source[0].toUpperCase();
  }

  // Fallback to "U" for "User" when nothing is available.
  return 'U';
}
