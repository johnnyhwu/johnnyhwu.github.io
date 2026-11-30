# GSC MCP Authentication Setup

By default, `.agents/plugins/gsc/mcp_config.json` uses a local OAuth Desktop client (`~/.config/gsc/client_secrets.json`).
Because Google Cloud OAuth apps in **Testing** mode expire refresh tokens every ~7 days, GSC calls can time out mid-session.

## Recommended Upgrade: Google Cloud Service Account (No 7-Day Expiry)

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
4. Switch `.agents/plugins/gsc/mcp_config.json` `env` to point at the Service Account key:
   ```json
   "env": {
     "GOOGLE_APPLICATION_CREDENTIALS": "${HOME}/.config/gsc/service-account.json"
   }
   ```
5. Reconnect MCP (`/mcp`). Service Account tokens refresh automatically with no interactive browser login and no 7-day expiry.
