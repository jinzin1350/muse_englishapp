// 1) Redirect the Cloudflare Pages default subdomain (*.pages.dev) to the
//    canonical domain museenglishapp.com (301, path+query preserved).
// 2) (2026-12-12) Keep repo-only files off the public site: source,
//    build tools, SQL, notes and Python scripts are deployed with the repo
//    root but the app never loads them at runtime. They now return 404.
const PRIVATE_PREFIXES = ['/src/', '/tools/', '/supabase/', '/seo/', '/.github/'];
const PRIVATE_EXT = /\.(md|py|pyc|sql|mjs|sh|toml|ya?ml|lock)$/i;

function isPrivatePath(pathname) {
  let p;
  try { p = decodeURIComponent(pathname); } catch (e) { p = pathname; }
  p = p.replace(/\/{2,}/g, '/');
  const lower = p.toLowerCase();
  if (PRIVATE_PREFIXES.some(function (x) { return lower.indexOf(x) === 0 || lower === x.slice(0, -1); })) return true;
  if (PRIVATE_EXT.test(lower)) return true;
  if (lower.indexOf('/build-') === 0) return true;
  return false;
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === 'muse-englishapp.pages.dev' || url.hostname.endsWith('.muse-englishapp.pages.dev')) {
    url.hostname = 'museenglishapp.com';
    return Response.redirect(url.toString(), 301);
  }
  if (isPrivatePath(url.pathname)) {
    return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  return context.next();
}


