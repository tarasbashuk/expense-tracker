# ChatGPT and Expense Tracker

The stateless Streamable HTTP endpoint accepts one dedicated Clerk OAuth client and one Clerk user. It never uses the browser session to authorize reads. Leave MCP_CLERK_USER_ID unset to disable both routes.

## Configure the connection

1. In the production Clerk instance, find your existing Google-linked Expense Tracker user under Users. Copy its user ID, which starts with `user_`. Check that this account already has Expense Tracker settings.
2. Create a dedicated Clerk OAuth application for ChatGPT with the `openid`, `email`, `profile` and `offline_access` scopes and opaque access tokens. Use the exact redirect URI shown by ChatGPT for this connection. If the callback is only available after creating the connection, update the Clerk redirect URI before signing in. Keep consent enabled. No Gmail permissions are needed.
3. Set the following variables in the same deployment as the existing Clerk and database configuration. Use the canonical HTTPS origin without a trailing slash. For the issuer, copy the exact issuer from the Clerk OAuth discovery document for this instance. Verify its authorization and token endpoints belong to that instance.

   ```dotenv
   NEXT_PUBLIC_APP_URL=https://tracker.example.com
   MCP_CLERK_ISSUER=https://clerk.example.com
   MCP_CLERK_USER_ID=user_replace_me
   MCP_OAUTH_CLIENT_ID=replace_with_dedicated_client_id
   ```

4. Deploy. Verify that GET `/.well-known/oauth-protected-resource/api/mcp` returns the expected resource and issuer. An unauthenticated POST to `/api/mcp` should return 401 with a WWW-Authenticate challenge. A browser GET to the MCP endpoint itself is unsupported.
5. In ChatGPT developer mode create a private app using `https://tracker.example.com/api/mcp` on your domain. Choose OAuth with the pre-registered client credentials from Clerk. Enter the secret only in the ChatGPT OAuth setup. Automatic client registration would issue a different client ID and the server would reject it.
6. Connect using the same Google account. Verify that seven tools appear. Ask for last month's totals, compare with the dashboard, then check a paginated transaction query. A different Clerk account should receive 403. Revoke the grant in Clerk to stop access.

## What ChatGPT receives

Tool results become available to ChatGPT, including decrypted transaction descriptions for list requests. Use summary tools when descriptions are unnecessary. No tool writes to the database. Balance, summaries without a category and the forecast total include unrevealed amounts just like the app. Lists and category results are visible-only. Comparing them can reveal aggregate differences. Only discuss surprises marked revealedSurprise by the server.

- `get_app_context` provides ledger rules, currency, credit tracking settings, categories and tag names.

- `get_balance` includes the initial amount and all recorded activity.
- `get_summary`, `get_category_stats` and `get_transactions` require inclusive YYYY-MM-DD start and end dates. Optional filters are exact category and type (Income or Expense). Transaction pages default to 50 rows, up to 100. Pass nextOffset as offset until null.
- `get_recurring_transactions` lists previous-month recurring expenses with payments remaining and no expired end date.
- `get_monthly_forecast` estimates monthly expenses from 12 complete UTC months, excluding Others.

See [Clerk MCP setup](https://clerk.com/docs/guides/ai/mcp/build-mcp-server) and [OpenAI OAuth setup](https://developers.openai.com/plugins/build/auth).
