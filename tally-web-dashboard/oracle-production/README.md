# Oracle production gateway

This stack requires a dedicated production Kong at prod-kong on the external syncora-production-api network. Never attach the test network. The web listener is loopback only. Recheck port 18974 before use.

Place the production Vite build under web. Use the production site origin for both app and backend, with the new public anon configuration. Check that there are no legacy project requests. Place the three oracle-*.mjs service entrypoints, package metadata, api/_lib and locked Node 22 production dependencies under runtime. Use separate server-managed env files under /etc/syncora-production. Each requires SUPABASE_SERVICE_ROLE_KEY. OTP and staff require WHATSAPP_OTP_API_URL and WHATSAPP_OTP_API_KEY. OTP and recovery require MAIL_USER and MAIL_PASS. No credentials belong in this directory.

Run sh test-gateway.sh on the Oracle test VM for isolated routing checks. It uses an ephemeral container with networking disabled and a simulated backend. The gateway health path only checks Nginx. Verify authenticated application requests separately. Check the trusted proxy and client IP configuration before enabling traffic. Staff sending stays disabled. Connector download, contact, payments, invoice extraction and other unconfigured API routes return 404. Never direct customers to this stack until the remaining gates in ORACLE-CUTOVER.md pass.
