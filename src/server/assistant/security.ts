export function isLocalRequest(host: string | null, origin: string | null) {
  const allowedHosts = new Set(['127.0.0.1', 'localhost']);

  if (!host) {
    return false;
  }

  const hostName = host.split(':')[0];
  if (!allowedHosts.has(hostName)) {
    return false;
  }

  if (!origin) {
    return true;
  }

  try {
    const originUrl = new URL(origin);
    return allowedHosts.has(originUrl.hostname);
  } catch {
    return false;
  }
}
