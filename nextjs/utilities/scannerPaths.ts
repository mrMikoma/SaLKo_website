/**
 * Addresses that only bots looking for holes in WordPress, other CMSs and
 * careless servers ask for. The site has nothing like them, so proxy.ts
 * answers a bare 404: no page to render, and no visit in the statistics.
 */
const SCANNER_PATHS = [
  /\.(php\d?|phtml|aspx?|jspx?|cgi|env|ini|sql|bak|old|swp)(\/|$)/i,
  /^\/(wp|wordpress|cms|joomla|drupal|typo3|administrator|adminer|phpmyadmin|pma|mysql|cgi-bin|vendor|xmlrpc)(\/|$)/i,
  /\/wp-[a-z]+/i,
  // .env, .git/config, .aws/credentials…
  /\/\.(?!well-known(\/|$))/i,
];

export const isScannerPath = (pathname: string) => SCANNER_PATHS.some((pattern) => pattern.test(pathname));

/** The folders of app/admin, so that a made-up admin address isn't asked to log in */
export const ADMIN_PAGES = ["bulletins", "hinnasto", "laskut", "laskutus", "lennot", "tilastot", "users"];

export const isAdminPage = (pathname: string) => {
  const section = pathname.split("/")[2];
  return !section || ADMIN_PAGES.includes(section);
};
