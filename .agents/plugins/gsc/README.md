# GSC MCP Authentication Setup

`.agents/plugins/gsc/mcp_config.json` authenticates with a Google Cloud Service Account key
(`~/.config/gsc/service-account.json`), so no browser login is needed and nothing expires after 7 days.

Environment variables read by `mcp-search-console` (checked against 0.6.0):

- `GSC_CREDENTIALS_PATH`: path to the Service Account JSON. The server does **not** read `GOOGLE_APPLICATION_CREDENTIALS`.
- `GSC_SKIP_OAUTH=true`: required, because the server tries OAuth first and would otherwise wait for a browser login.

## Service Account Setup (new machine or new key)

1. In Google Cloud Console (the same project where Search Console API is enabled), go to **IAM & Admin → Service Accounts** and create a Service Account (e.g. `datasciocean-gsc-ro`).
2. Create a JSON key and save it locally outside the repo at:
   ```bash
   ~/.config/gsc/service-account.json
   chmod 600 ~/.config/gsc/service-account.json
   ```
   **Never commit any key file into this repository.**
3. In **Google Search Console → Settings → Users and permissions**, add the Service Account email (`...@...iam.gserviceaccount.com`) with **Restricted** (read-only) permission on both properties:
   - `sc-domain:datasciocean.com`
   - `https://datasciocean.com/`
4. Confirm `.agents/plugins/gsc/mcp_config.json` `env` points at the key:
   ```json
   "env": {
     "GSC_CREDENTIALS_PATH": "${HOME}/.config/gsc/service-account.json",
     "GSC_SKIP_OAUTH": "true"
   }
   ```
5. Reconnect MCP (`/mcp`). Service Account tokens refresh automatically with no interactive browser login and no 7-day expiry.

A key that authenticates but sees an empty property list (or gets `403 User does not have sufficient permission`)
means step 3 is missing for that property.

## Fallback: OAuth Desktop client

Set `GSC_OAUTH_CLIENT_SECRETS_FILE` to `${HOME}/.config/gsc/client_secrets.json` and remove `GSC_SKIP_OAUTH`. While the
OAuth app is in **Testing** mode its refresh token expires about every 7 days and GSC calls can hang mid-session.
