# Remembered device sessions

The login form enables **Залишатися в системі на цьому пристрої** by default. Uncheck it on a shared device. With this option disabled, the short JWT remains in tab session storage and expiry requires login again.

Remembered sessions survive browser restarts and renew short access JWTs automatically. They expire after 30 days without renewal; successful renewal extends the inactivity deadline. Access JWT lifetimes and the production maximum of four hours are unchanged. Backend-issued refresh credentials are high-entropy opaque values, stored only as SHA-256 hashes in the database. A manual logout revokes the server session and its access JWTs; password changes and disabled accounts invalidate them. If offline during logout, the local session is removed but server revocation cannot be confirmed.

The deployed frontend custom domain and Render API are cross-site, so a third-party cookie would not reliably work across browsers. The remembered token is stored in browser localStorage; this means XSS or someone with access to the browser profile can obtain it. Keep the strict deployed Content Security Policy, use only on trusted devices, do not log refresh credentials, and use an HTTPS same-site API and HttpOnly cookies if the hosting architecture changes.

Existing logins (and bootstrap, invite acceptance, password-reset sign-ins) continue to use the legacy short session until the next normal login. No password is stored in the browser.
