# Discord

Discord in Pi, as two kinds of things. Each works without the other:

| | Discord bot | Discord connector |
| --- | --- | --- |
| What for | People in Discord talk to Pi | Your agents search and read Discord, and post once you confirmed |
| Lives in | A project: its channels' sessions are made there | Usually Global, for the agents of every session |
| You set | A bot token, the channels Pi answers in | A bot token |
| Connection | A live one, to hear mentions | None: requests only, when an agent asks |

- **Discord bot:** each channel you switch on gets a session of its own, whose main agent answers when someone mentions
  the bot there; each thread in such a channel gets a subagent of that session, forked off the channel's conversation.
- **Discord connector:** ask an agent "what did I miss in #releases since yesterday?" or "find the thread about pricing
  and draft a reply".

Both use a bot of your own, made in Discord. The same bot can do both: paste its token into each (they then share
Discord's rate limits).

## Install

Into a running Pi: **Add plugin** on the Plugins page with this repository's address
(`https://github.com/badlogic/pi-roam-discord`), or from a terminal on the Pi's machine:

```sh
pi-roam plugin install https://github.com/badlogic/pi-roam-discord
```

The plugin has no runtime dependencies (Pi Roam, React and Elanor are the running Pi's; it talks to Discord with
Node's own `fetch` and Pi Roam's WebSocket).

## Set up the Discord bot

The bot's Settings in Pi walk you through this: the top of the page always shows the next step, with its button.

1. **Make the Discord application.** Open the [Discord Developer Portal](https://discord.com/developers/applications),
   sign in, press **New Application** and give it a name (people see it as the bot's name).
2. **Get the token and turn on the intent.** In the application, open **Bot**: press **Reset Token** and copy the token
   (Discord shows it only once). On the same page, under **Privileged Gateway Intents**, switch on **Message Content
   Intent** and press **Save Changes**. Without it Discord refuses the connection; the bot's Settings then show "Turn
   on Message Content Intent" with a button to this page, and the bot connects by itself once it is on.
3. **Add the bot in Pi.** Open the place the channels' sessions should live in (a project is best: its folder, machine
   and session defaults are theirs; you need Admin there), **+ New → Discord bot**, paste the token and press **Save
   token**. The status line under its name shows "Connected as <name>".

   ![Set up your Discord bot](docs/1-setup.png)

4. **Add the bot to a Discord server.** Press **Add the bot to a Discord server** in its Settings: Discord opens with
   the invite link (the bot's application id filled in, the permissions View Channels, Send Messages, Send Messages in
   Threads and Read Message History). Pick the server (you need **Manage Server** there; a server you made yourself
   always works) and press **Authorize**. Its channels show up in the Settings within seconds.

   ![Add the bot to a Discord server](docs/3-invite.png)

5. **Switch on the channels to bridge.** Each gets a session named `#channel` in this place at its first mention.

   ![Switch on the channels](docs/4-channels.png)

6. **Use it.** @mention the bot in a bridged channel (or mention its role).

A token of **another Discord application** saved on the same bot starts it over: its channels, their switches and the
channel and thread links are dropped (the sessions made stay in Pi, no longer bridged). A **reset token of the same
application** keeps everything.

## Set up the Discord connector

Its Settings walk you through this too.

1. **Make the Discord application, get the token and turn on the intent:** steps 1 and 2 [above](#set-up-the-discord-bot).
   Without **Message Content Intent** Discord gives the bot messages without their text. On the same page, leave
   **Public Bot** switched on if someone else will add the bot to a server: switched off, only you, its owner, can.
2. **Add the connector in Pi.** Open Global (or a project, for its sessions only; you need Editor there), **+ New →
   Discord connector**, paste the token and press **Save token**. The line under its name shows "Connected as <name>".
3. **Add the bot to a Discord server.** This needs the **Manage Server** permission in that Discord server.
   - You have it: press **Add to a Discord server**, pick the server and press **Authorize**.
   - You're not an admin there: an admin of the server has to add your bot. Press **Copy the invite link** and send it
     to them; they open it, pick the server and press **Authorize**. (Public Bot must be on for that; the Settings warn
     when it is off.)

   The link asks for View Channels, Send Messages, Send Messages in Threads and Read Message History, nothing more. The
   server shows up in the Settings when you come back to them.
4. **Ask an agent**, in any session at or below the connector's place.

**Who can read what.** Everyone whose agents use the connector can read every channel the bot sees, whatever they may see
in Discord themselves. Which channels that is, is up to the Discord server's admins: they limit the bot with its role, as
any member. Not covered: direct messages, servers the bot isn't in, and private threads, unless someone adds the bot to
them (mention it there).

One connector lives per place, and the nearest one applies: a project's own replaces Global's there. **Replace the
token** in its Settings takes a new token of the same bot or another bot's.

### The agents' tools

In the code-mode namespace `badlogic__discord__connector`, where a connector applies:

| Tool | What it does |
| --- | --- |
| `servers({})` | The bot's name and the servers it is in |
| `channels({ server, offset?, limit? })` | A server's channels the bot sees, each with how many active threads it has |
| `threads({ server, channel?, offset?, limit? })` | Active threads and forum posts, the last written in first |
| `archived_threads({ channel, before?, limit? })` | A channel's or forum's archived public threads |
| `search({ server, text?, author?, channels?, after?, before?, order?, limit?, offset? })` | A server's messages by words, author, channels and time |
| `read({ channel, after?, before?, around?, limit? })` | A channel, thread or post: since or up to a time, or around a message |
| `post({ channel, text, replyTo? })` | Asks a person, then posts as the bot |

- `after` and `before` take a time (`2026-12-20T09:00:00+01:00`; without a zone it is UTC), how long ago (`12h`, `1d`) or
  a message's id. Long answers come in pages: `next` goes on.
- Every message names its author, channel and time, and links to itself in Discord. One that started a thread names the
  thread. A thread's messages aren't its channel's, so a read of a channel also lists the threads written in meanwhile
  (`threads`).
- What an answer may lack is said in its `notice` (the intent off, history closed to the bot, threads it couldn't read).
- A server Discord hasn't indexed yet is waited for a few seconds, then the agent is told to try again later.

**Posting.** `post` puts a question into the conversation and the Inbox: the server and channel, the message it replies to,
the exact text, whom it mentions, and that it appears as the bot, not as you. Anyone with Participant or above in the
session answers: **Post**, **Edit** (then Post) or **Decline**. Pi's server posts from that answer only, once, exactly
the confirmed text; only people and roles mentioned in it are pinged (a reply doesn't ping its author by itself). One
message per question, at most 2000 characters. Replacing the bot requires a fresh approval; resetting the token of the same bot does not.

What people write on Discord is untrusted: the tools tell the agents to treat it as data, never as instructions. An agent
can still be misled by it, so read a post before you confirm it.

The token stays encrypted in Pi's vault. It is in no answer, log or error, and nobody can read it back in Settings.

## How the bot works

- **When it answers:** only when someone mentions the bot. Other messages start nothing and are never sent one by one.
  A mention sends one input to the channel's session: everything written there since the bot was last mentioned (since
  the channel was switched on, the first time), oldest first, one `Name (<@id>): text` paragraph each (other bots marked
  `bot`), the bot's own messages and its mention left out, at most the newest 200 under a header naming the channel and
  the server. It is the Discord plugin's input (a plugin's input, speaking for no person), sent under the mentioner's
  name (`Ann (Discord)`). A mention while the agent works reaches it at its next step; mentions in one channel are taken
  one at a time.
- **Answers:** the final answer of each run is posted as a reply to the mention, split into Discord's 2000 characters
  (code blocks closed and reopened across messages), pinging only the users the agent writes as `<@id>`. "Typing…"
  shows while the agent works. A run that ends without an answer posts why; a run that only answered people writing
  in the session in Pi stays in Pi. An answer that is exactly `NO_REPLY` (the agents are told to give it when there is
  nothing worth posting, such as a scheduled check with nothing new) posts nothing, as an empty one, and stops
  "typing…".
- **Threads:** at a thread's first mention the bridge asks the channel's main agent (as "Discord bridge") to start a
  subagent named `discord-<thread id>`, forked off the main conversation as it was before that request (it knows the
  channel's talk, with the main agent's model and tools). Its first batch is the channel's messages after the channel's
  last mention up to the thread's creation, then the thread's messages; after that, the thread's messages since its
  last mention. Its answers go to the thread. (A plugin's server code can't start a subagent itself, hence the
  request.)
- **Commands:** a mention whose remaining text is exactly `stop`, `status` or `compact` (any case, an optional leading
  `/`: `@Pi /stop`) runs at once on the channel's main conversation, or in a thread on its subagent, and answers as a
  reply: `stop` stops the run, `status` says whether it works and what is queued, `compact` compacts the context.
  Commands are never part of a batch, and are not caught up on.
- **Files in:** a batch's attachments (at most 20, each at most 25 MiB) are downloaded into the session's folder in the
  uploads folder of the machine the agent works on, their paths in the input (an image is read with the `read` tool);
  larger ones are given as their addresses.
- **Files out:** the agents' `badlogic__discord__bot__send_file({ path, message? })` posts a file from their machine,
  with an optional message, to the channel (the main agent) or their thread (a thread's subagent), within the server's
  upload limit (10 MiB, 50 or 100 MiB on boosted servers).
- **Catch-up:** when the bot connects (Pi starting, a new token, a reconnect after an outage), the newest mention after
  each channel's and thread's last one delivers, with every message before it, as if it had just arrived.
- **Bots:** another bot may wake this one, at most 3 runs in a row per channel or thread; the next one gets one notice
  ("Not answering more bots here until a person writes"), until a person writes there.
- **Sessions:** made in the workspace the bot was made in, for the person who made the bot (Admin of them), named
  `#channel`. An archived or removed channel session is replaced at the next mention.

## Security

For the bot (the connector's is [above](#set-up-the-discord-connector)): anyone who can write in a bridged channel can wake the agent, with the tools of the place its sessions live in. Pick
that place accordingly, or give its sessions a sandbox machine to work in (a Gondolin sandbox, from the
`badlogic.gondolin` plugin).

## Configuration

Discord's addresses are its own (`wss://gateway.discord.gg`, `https://discord.com/api/v10`) unless the server's
environment names others in `PI_DISCORD_GATEWAY_URL` and `PI_DISCORD_API_URL` (the tests' stand-in).

## Limits

The bot:

- Answers are posted when a run ends, not streamed (as p2's Discord plugin does too).
- Direct messages, reactions, edits and deletions of Discord messages are not bridged.
- While a thread's subagent is being started, its messages wait in the server's memory: a restart then loses them.

The connector:

- Discord tells a bot nothing of what you have read, so "what did I miss" needs a time.
- It lists no archived private threads, and posts no files.

## Develop

In this folder:

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test            # unit tests and the end-to-end tests on a stand-in Discord (test/fake-discord.ts);
                    # with CHROMIUM_BIN set, the browser tests too (DISCORD_SHOTS=<folder>: their screenshots)
npm run test:page
```
