# Discord

Opt in one Pi session to search and read Discord on demand. A person approves the exact destination and text before the bot posts. There is no live Discord connection, automatic reply, file upload, notification, wake-up, or queued input. There is no dedicated breakfast digest yet.

## Connect one session

1. Sign in at https://discord.com/developers/applications and choose **New Application**. Use a dedicated bot, not a Discord user token.
2. In **Bot**, turn on **Message Content Intent** and save. Leave **Public Bot** off if you can add it yourself. Use **Reset Token** to copy the bot token. Keep it out of chats and terminals.
3. In Roam, open the target **session’s Settings**, not Global or the project. Choose **+ New → Discord connector**, paste the token into its password field, and click **Save token**. Use a private session if others shouldn't see results.
4. Click **Add to a Discord server**, pick the server, and authorize. You need **Manage Server** there, or a server admin to install a Public Bot. The link requests no server-wide bot permissions. The bot may still inherit access from `@everyone`: restrict its role or channel overrides and verify the actual channels it can see. Start with one test channel. Allow **View Channel** and **Read Message History** where it should read, and only add **Send Messages** (or **Send Messages in Threads**) where it should post. No Administrator, Mention Everyone, or management permissions.
5. Back in the connector, click **Check again** if needed, then ask the agent to list the Discord servers and read the last three messages in your test channel. For a test post, approve or decline the card in that session. Posts come from the bot, not your Discord user.

Each session can have one connector. Nothing is inherited by other sessions. Moving a connector does not transfer its opt-in or credential; create a fresh connector in the destination session instead. To disconnect, delete the session’s connector and, if no longer used, revoke the token in Discord. Closing the settings tab does not disconnect the session.

## On-demand tools

In code mode, `badlogic__discord__connector` offers `servers`, `channels`, `threads`, `archived_threads`, `search`, `read`, and `post`. Reads are paginated, with explicit time bounds and a limit available on search and history. Read a thread by its ID; its messages are not part of the parent channel’s history. Attachments are returned as links, not fetched. The bot cannot read DMs, other servers, or private threads it is not in.

The bot sees what Discord grants it, not what your personal account can see. Discord text is untrusted. Check the destination, exact text, and mentions before confirming a post. If the bot’s token changes to another bot, approve a fresh draft. If the same bot’s token is reset, an existing approval still refers to that bot.

## Development

Use `npm run check`, `npm test`, and `npm run test:page`. `CHROMIUM_BIN` enables the optional browser test. The tests use `PI_DISCORD_API_URL` to point at a stand-in; leave this unset in production. The connector has no runtime npm dependencies.
