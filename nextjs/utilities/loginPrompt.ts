import { returnPath } from "@/utilities/safeRedirect";

// What Auth.js's ?error= means here: a Google login that was cancelled or
// failed comes back to the front page (auth.ts, pages.signIn)
const ERROR_TEXT: Record<string, string> = {
  OAuthCallbackError: "Google-kirjautuminen keskeytyi tai ei onnistunut. Yritä uudelleen.",
  OAuthSignInError: "Google-kirjautumisen aloitus ei onnistunut. Yritä uudelleen.",
  OAuthAccountNotLinked: "Tällä sähköpostiosoitteella on jo tunnus. Kirjaudu salasanalla tai ota yhteyttä ylläpitoon.",
  AccountNotLinked: "Tällä sähköpostiosoitteella on jo tunnus. Kirjaudu salasanalla tai ota yhteyttä ylläpitoon.",
  CredentialsSignin: "Virheellinen sähköpostiosoite tai salasana.",
  MissingCSRF: "Kirjautumislomake vanheni. Yritä uudelleen.",
};

export interface LoginParams {
  paluu?: string;
  callbackUrl?: string;
  error?: string;
  hairio?: string;
}

/**
 * Whether the front page opens the login, where the login leads, and what it
 * says first. ?paluu= is the page a visitor who isn't logged in asked for
 * (proxy.ts); ?callbackUrl= and ?error= come from Auth.js.
 */
export function loginPrompt({ paluu, callbackUrl, error, hairio }: LoginParams) {
  if (!paluu && !callbackUrl && !error) return null;
  return {
    target: returnPath(paluu ?? callbackUrl),
    // The session couldn't be checked while the database was down
    notice: hairio
      ? "Palvelussa on häiriö, eikä jäsenalue juuri nyt avaudu. Yritä hetken kuluttua uudelleen; olet todennäköisesti yhä kirjautuneena."
      : error
        ? (ERROR_TEXT[error] ?? "Kirjautuminen ei onnistunut. Yritä uudelleen.")
        : null,
  };
}
