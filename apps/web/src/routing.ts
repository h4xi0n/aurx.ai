/// <reference types="vite/client" />

/** Normalizes Vite's BASE_URL to '/' or '/subpath' without trailing slash. */
export function normalizeBaseUrl(
  baseUrl: string = import.meta.env.BASE_URL ?? '/'
): string {
  if (!baseUrl || baseUrl === '/') return '/';
  const withLeading = baseUrl.startsWith('/') ? baseUrl : `/${baseUrl}`;
  return withLeading.endsWith('/') ? withLeading.slice(0, -1) : withLeading;
}

/** Strips the configured base path from a browser pathname to yield an app-relative route. */
export function stripBasePath(
  rawPathname: string,
  baseUrl: string = import.meta.env.BASE_URL ?? '/'
): string {
  const base = normalizeBaseUrl(baseUrl);
  const path = rawPathname || '/';
  if (base === '/') return path.startsWith('/') ? path : `/${path}`;
  if (path === base || path === `${base}/`) return '/';
  if (path.startsWith(`${base}/`)) return path.slice(base.length) || '/';
  return path.startsWith('/') ? path : `/${path}`;
}

/** Prepends the configured base path to an app-relative route for history.pushState and hrefs. */
export function withBasePath(
  appPath: string,
  baseUrl: string = import.meta.env.BASE_URL ?? '/'
): string {
  const base = normalizeBaseUrl(baseUrl);
  const cleanAppPath = appPath.startsWith('/') ? appPath : `/${appPath}`;
  if (base === '/') return cleanAppPath;
  if (cleanAppPath === '/') return `${base}/`;
  return `${base}${cleanAppPath}`;
}
