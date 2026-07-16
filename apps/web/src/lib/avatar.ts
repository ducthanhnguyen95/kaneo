export function getAvatarFallback(name?: string | null, email?: string | null) {
  const normalizedName = name?.trim();

  if (normalizedName) {
    const parts = normalizedName.split(/\s+/);
    const initials =
      parts.length === 1
        ? parts[0].slice(0, 2)
        : `${parts[0][0]}${parts[parts.length - 1][0]}`;

    return initials.toUpperCase();
  }

  return email?.trim().slice(0, 2).toUpperCase() || "U";
}
