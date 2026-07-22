export function isSystemServiceRouteAllowed(method: string, path: string) {
  const apiPath = path.startsWith("/api") ? path.slice(4) || "/" : path;

  if (method === "GET" && apiPath.startsWith("/integration/")) {
    return true;
  }

  if (
    (method === "GET" || method === "POST") &&
    /^\/task\/[^/]+$/.test(apiPath)
  ) {
    return true;
  }

  return (
    method === "GET" && /^\/slack-integration\/project\/[^/]+$/.test(apiPath)
  );
}
