// What a connector's bot reads and posts on Discord, for one call of an agent or of its Settings: the answers of the
// kind's methods (`connector-kind.ts`), read over the bot's REST client. Every list is a page, every read is bounded
// (`WORDS_MAX`), and what an answer may lack is said in its `notice`. A failure is a refusal in plain words
// (`discord/refusals.ts`), a token Discord refuses also told to `refused`. Names of servers and channels are kept for a
// moment (`Recent`), so a script's many calls don't ask for them again. It knows no thing, secret or caller.

import { type Context, checkValue, invalid, type Static } from "@earendil-works/pi-roam/v1";
import type { ChannelId } from "./channel-id.ts";
import type {
	ArchivedThreadsAnswer,
	ChannelRow,
	ChannelsAnswer,
	ChannelType,
	ConnectorServer,
	DraftPost,
	ListArchivedThreads,
	ListChannels,
	ListThreads,
	MessageRow,
	PostDraft,
	ReadAnswer,
	ReadMessages,
	Search,
	SearchAnswer,
	ThreadRow,
	ThreadsAnswer,
} from "./connector-kind.ts";
import { Snowflake } from "./connector-kind.ts";
import {
	cut,
	EXCERPT_MAX,
	linkOf,
	type ReadMessage,
	type RowPlace,
	rowOf,
	textOf,
	withheld,
} from "./discord/message-row.ts";
import { type Attempt, refusalOf } from "./discord/refusals.ts";
import { type DiscordChannel, DiscordError, type OutgoingMessage, type Rest } from "./discord/rest.ts";
import { OFFSET_MAX, searchGuild, searchRefusal } from "./discord/search.ts";
import {
	archivedThreads,
	type DiscordThread,
	FORUM_TYPES,
	newestFirst,
	THREAD_TYPES,
	threadRow,
	threadsIn,
	threadsSince,
} from "./discord/threads.ts";
import { BOUND_FORMS, boundOf } from "./discord/times.ts";
import type { ConfirmedPost } from "./post-request.ts";

/** What a client is made with. */
export type ClientOptions = {
	readonly rest: Rest;
	readonly recent: Recent;
	readonly sleep: (ms: number) => Promise<void>;
	/** Called when Discord refuses the bot's token. */
	readonly refused: () => void;
	readonly context: Context;
};

/** A person as Discord answers them (the fields read). */
type User = { readonly id: string; readonly username: string; readonly global_name?: string | null };

/** A server's member as Discord answers them (the fields read). */
type Member = { readonly nick?: string | null; readonly user?: User };

/** A channel as a server's list answers it (the fields read beside a channel's). */
type ListedChannel = DiscordChannel & { readonly topic?: string | null; readonly position?: number };

/** Where a call reads or posts: a channel or thread, its server, a thread's channel. */
type Place = RowPlace & {
	readonly type: number;
	readonly guildName: string;
	/** The id of its last message, when Discord names one. */
	readonly last: string | undefined;
};

/** The kinds of channels the tools list, by Discord's numbers. */
const TYPES: Readonly<Record<number, ChannelType>> = {
	0: "text",
	2: "voice",
	5: "announcement",
	13: "stage",
	15: "forum",
	16: "media",
};

/** Discord's number for a category (it holds channels, no messages). */
const CATEGORY = 4;

/** The most characters of messages one answer gives. */
const WORDS_MAX = 60_000;

/** The most threads a read of a channel names. */
const THREADS_MAX = 50;

/** The most characters of a channel's topic. */
const TOPIC_MAX = 300;

/** How many pages of 200 servers are read at most. */
const GUILD_PAGES = 5;

/** How many people a draft's mentions are looked up for at most. */
const NAMES_MAX = 10;

/** How long names stay known, and lists of active threads (short: a read must not miss a thread written in just now). */
const NAMES_MS = 60_000;
const THREADS_MS = 5_000;

/** What reading a channel, and posting in it, needs. */
const READING: Attempt = { doing: "reading the channel", needs: "View Channel and Read Message History" };
const POSTING: Attempt = {
	doing: "posting",
	needs: "View Channel, Read Message History and Send Messages (in a thread: Send Messages in Threads)",
};

/** Said when Discord gave people's messages without their words. */
const WITHHELD =
	"Some messages came without their text: Message Content Intent is switched off for the bot. A person switches it on " +
	"on the bot's page in the Discord Developer Portal (Privileged Gateway Intents).";

/** One bot's calls for one method (see the file's head). */
export class Client {
	readonly #options: ClientOptions;
	/** What this call asked Discord for already, by path. */
	readonly #asked = new Map<string, Promise<unknown>>();

	constructor(options: ClientOptions) {
		this.#options = options;
	}

	/** The Discord account authenticated by this client; fail closed if Discord does not identify it. */
	async identity(): Promise<User> {
		const me = (await this.#get("/users/@me", { doing: "asking for the bot", needs: "nothing" })) as User | null;
		if (me == null || checkValue(Snowflake, me.id) !== undefined || typeof me.username !== "string")
			throw invalid("args", "discord: Discord did not identify this bot");
		return me;
	}

	/** The bot's name, its application, and what that application allows. */
	async bot(): Promise<{ user: string; application: string; content: boolean; publicBot: boolean }> {
		const attempt = { doing: "asking for the bot", needs: "nothing" };
		const [me, application] = (await Promise.all([
			this.#get("/users/@me", attempt),
			this.#get("/applications/@me", attempt),
		])) as [User, { id: string; flags?: number; bot_public?: boolean }];
		return {
			user: nameOf(me).slice(0, 200),
			application: application.id,
			// The intent, for a bot in 100 servers or more, or in fewer.
			content: ((application.flags ?? 0) & ((1 << 18) | (1 << 19))) !== 0,
			publicBot: application.bot_public !== false,
		};
	}

	/** The servers the bot is in, by name. */
	async servers(): Promise<ConnectorServer[]> {
		const found: ConnectorServer[] = [];
		for (let page = 0, after = "0"; page < GUILD_PAGES; page++) {
			const guilds = (await this.#get(
				"/users/@me/guilds",
				{ doing: "listing the servers", needs: "nothing" },
				new URLSearchParams({ limit: "200", after }),
			)) as { id: string; name: string }[];
			found.push(...guilds.map(({ id, name }) => ({ server: id, name: name.slice(0, 200) })));
			if (guilds.length < 200) break;
			after = guilds.at(-1)!.id;
		}
		return found.sort((a, b) => a.name.localeCompare(b.name));
	}

	async listServers(): Promise<{ bot: string; servers: ConnectorServer[] }> {
		const [me, servers] = await Promise.all([this.identity(), this.servers()]);
		return { bot: nameOf(me), servers };
	}

	async listChannels({
		server,
		offset = 0,
		limit = 100,
	}: Static<typeof ListChannels>): Promise<Static<typeof ChannelsAnswer>> {
		const [serverName, channels, active] = await Promise.all([
			this.#guildName(server),
			this.#channels(server),
			this.#active(server),
		]);
		const categories = new Map(channels.filter((each) => each.type === CATEGORY).map((each) => [each.id, each]));
		const placed = (each: ListedChannel) => categories.get(each.parent_id ?? "")?.position ?? -1;
		const rows = channels
			.filter((each) => TYPES[each.type] !== undefined)
			.sort((a, b) => placed(a) - placed(b) || (a.position ?? 0) - (b.position ?? 0))
			.map((each): ChannelRow => {
				const category = categories.get(each.parent_id ?? "")?.name;
				return {
					// Cast: a channel's id, as Discord sent it.
					channel: each.id as ChannelId,
					name: each.name ?? "",
					type: TYPES[each.type]!,
					...(category ? { category } : {}),
					...(each.topic ? { topic: cut(each.topic, TOPIC_MAX) } : {}),
					activeThreads: active.filter((thread) => thread.parent_id === each.id).length,
					link: linkOf(server, each.id),
				};
			});
		return { server, serverName, channels: rows.slice(offset, offset + limit), ...paged(rows.length, offset, limit) };
	}

	async listThreads({
		server,
		channel,
		offset = 0,
		limit = 50,
	}: Static<typeof ListThreads>): Promise<Static<typeof ThreadsAnswer>> {
		const [active, names] = await Promise.all([this.#active(server), this.#names(server)]);
		const of = newestFirst(active.filter((each) => channel === undefined || each.parent_id === channel));
		return {
			threads: of
				.slice(offset, offset + limit)
				.map((each) => threadRow(each, server, names.get(each.parent_id ?? "") ?? "")),
			...paged(of.length, offset, limit),
		};
	}

	async listArchivedThreads({
		channel,
		before,
		limit = 50,
	}: Static<typeof ListArchivedThreads>): Promise<Static<typeof ArchivedThreadsAnswer>> {
		const place = await this.#place(channel);
		const page = await this.#try({ ...READING, doing: "listing the channel's archived threads" }, () =>
			archivedThreads(this.#options.rest, channel, before, limit),
		);
		return {
			threads: page.threads.map((each) => threadRow(each, place.guild, place.name)),
			...(page.next === undefined ? {} : { next: { before: page.next } }),
		};
	}

	async search(args: Static<typeof Search>): Promise<Static<typeof SearchAnswer>> {
		const { server, text, channels = [], order = "newest", limit = 25, offset = 0 } = args;
		const author = args.author === undefined ? undefined : await this.#author(server, args.author);
		const min = args.after === undefined ? undefined : after(args.after);
		const max = args.before === undefined ? undefined : before(args.before);
		let found: Awaited<ReturnType<typeof searchGuild>>;
		try {
			found = await searchGuild(
				this.#options.rest,
				server,
				{
					...(text === undefined ? {} : { text }),
					authors: author === undefined ? [] : [author],
					channels,
					...(min === undefined ? {} : { min }),
					...(max === undefined ? {} : { max }),
					order,
					limit,
					offset,
				},
				this.#options.sleep,
			);
		} catch (error) {
			throw this.#refusal(error, searchRefusal);
		}
		const names = new Map(await this.#names(server));
		const threads = await this.#threadsOf(server, found, names);
		for (const each of threads.values()) names.set(each.id, each.name ?? "");
		const rows = found.messages.map((message) => {
			const parent = threads.get(message.channel_id)?.parent_id;
			return rowOf(
				message,
				{
					// Casts: channels' ids, as Discord sent them.
					id: message.channel_id as ChannelId,
					name: names.get(message.channel_id) ?? "",
					guild: server,
					...(parent ? { parent: { channel: parent as ChannelId, name: names.get(parent) ?? "" } } : {}),
				},
				(id) => names.get(id),
			);
		});
		const next = offset + limit;
		const notices = [
			...(found.messages.some(withheld) ? [WITHHELD] : []),
			...(found.partial ? ["Discord is still indexing this server's older messages: some may be missing."] : []),
		];
		return {
			total: found.total,
			messages: rows,
			...(next < found.total && next <= OFFSET_MAX ? { next: { offset: next } } : {}),
			...(notices.length === 0 ? {} : { notice: notices.join(" ") }),
		};
	}

	async readMessages(args: Static<typeof ReadMessages>): Promise<Static<typeof ReadAnswer>> {
		const { channel, around } = args;
		if (around !== undefined && (args.after !== undefined || args.before !== undefined))
			throw invalid("args", "discord: `around` goes without `after` and `before`");
		const from = args.after === undefined ? undefined : after(args.after);
		const to = args.before === undefined ? undefined : before(args.before);
		const place = await this.#place(channel);
		const names = await this.#names(place.guild);
		const forum = FORUM_TYPES.has(place.type);
		const page = forum ? NO_MESSAGES : await this.#page(channel, { from, to, around, limit: args.limit ?? 50 });
		const { rows, next } = within(
			page,
			page.messages.map((message) => rowOf(message, place, (id) => names.get(id))),
			{ from, to, around },
		);
		const notices: string[] = [];
		if (page.messages.some(withheld)) notices.push(WITHHELD);
		// Discord answers a bot without Read Message History with no messages, and no error.
		const newer = place.last !== undefined && later(place.last, from ?? "0") && to === undefined;
		if (!forum && page.messages.length === 0 && newer)
			notices.push(
				"Discord gave no messages, yet the channel seems to have some: the bot may lack Read Message History there.",
			);
		// Around a message is a look at what surrounds it; any other read says which threads went on meanwhile.
		const since = from ?? (rows[0] === undefined ? "0" : earlier(rows[0].message));
		const threads =
			around === undefined && !THREAD_TYPES.has(place.type) ? await this.#threads(place, since, notices) : [];
		return {
			server: place.guild,
			serverName: place.guildName,
			channel,
			channelName: place.name,
			...(place.parent === undefined ? {} : { parent: place.parent }),
			messages: rows,
			threads,
			...(next === undefined ? {} : { next }),
			...(notices.length === 0 ? {} : { notice: notices.join(" ") }),
		};
	}

	/** What a person is shown of a message to post, read from Discord; refused where none can be posted. */
	async draft(connector: string, { channel, text, replyTo }: Static<typeof DraftPost>): Promise<PostDraft> {
		if (text.trim() === "") throw invalid("args", "discord: nothing to post: the text is blank");
		const place = await this.#place(channel);
		if (FORUM_TYPES.has(place.type))
			throw invalid("args", `discord: #${place.name} is a forum, which holds only threads: name one of its threads`);
		const names = await this.#names(place.guild);
		const [bot, replied, mentioned] = await Promise.all([
			this.identity(),
			replyTo === undefined
				? undefined
				: (this.#get(`/channels/${channel}/messages/${replyTo}`, {
						...READING,
						doing: "reading the message to reply to",
					}) as Promise<ReadMessage>),
			this.#mentioned(place.guild, text),
		]);
		return {
			connector,
			bot: nameOf(bot),
			botId: bot.id,
			serverName: place.guildName,
			channel,
			channelName: place.name,
			...(place.parent === undefined ? {} : { parentName: place.parent.name }),
			...(replied === undefined
				? {}
				: {
						replyTo: {
							message: replied.id,
							author: replied.author === undefined ? "" : nameOf(replied.author),
							text: cut(
								textOf(replied, (id) => names.get(id)),
								EXCERPT_MAX,
							),
						},
					}),
			text,
			names: mentioned,
		};
	}

	/** Where a confirmed post goes: its server, for its link. */
	async guildOf(channel: ChannelId): Promise<string> {
		return (await this.#place(channel)).guild;
	}

	/** Posts `post` as it is, pinging only whom its text mentions; answers the message's id, throws Discord's refusal. */
	send({ channel, text, replyTo }: ConfirmedPost, nonce: string): Promise<string> {
		return this.#options.rest.send(channel, outgoing(text, replyTo, nonce));
	}

	/** `error` of a post as a refusal in words. */
	postRefusal(error: unknown): Error {
		return this.#refusal(error, (each) => refusalOf(each, POSTING));
	}

	/** A page of channel `channel`'s messages, oldest first; `more`: others follow in the direction read. */
	async #page(
		channel: ChannelId,
		{ from, to, around, limit }: Range & { readonly limit: number },
	): Promise<{ readonly messages: readonly ReadMessage[]; readonly more: boolean }> {
		const query = new URLSearchParams({ limit: String(limit) });
		if (around !== undefined) query.set("around", around);
		else if (from !== undefined) query.set("after", from);
		else if (to !== undefined) query.set("before", to);
		const page = (await this.#get(`/channels/${channel}/messages`, READING, query)) as ReadMessage[];
		const messages = page
			.filter((each) => to === undefined || later(to, each.id))
			.sort((a, b) => (later(a.id, b.id) ? 1 : -1));
		return { messages, more: page.length >= limit && messages.length === page.length };
	}

	/** The threads of `place` written in after `since`, at most `THREADS_MAX`; what is left out goes to `notices`. */
	async #threads(place: Place, since: string, notices: string[]): Promise<ThreadRow[]> {
		let found: Awaited<ReturnType<typeof threadsSince>>;
		try {
			const active = await this.#active(place.guild);
			found = await this.#try(READING, () =>
				threadsSince(this.#options.rest, { channel: place.id, type: place.type, since, active }),
			);
		} catch (error) {
			this.#options.context.abortSignal?.throwIfAborted();
			notices.push(
				`The channel's threads could not be read, so newer messages in them may be missing here: ${
					error instanceof Error ? error.message : ""
				}`,
			);
			return [];
		}
		if (found.more || found.threads.length > THREADS_MAX)
			notices.push(
				"More threads of this channel have newer messages than `threads` names: list them with `threads` and " +
					"`archived_threads`.",
			);
		return found.threads.slice(0, THREADS_MAX).map((each) => threadRow(each, place.guild, place.name));
	}

	/**
	 * The threads the messages of search `found` are in, by id: as the search names them (not always), as `server`'s
	 * active ones, else (archived ones) asked for one by one; `names` holds the channels' names. One Discord doesn't
	 * give is left out.
	 */
	async #threadsOf(
		server: string,
		found: Awaited<ReturnType<typeof searchGuild>>,
		names: ReadonlyMap<string, string>,
	): Promise<ReadonlyMap<string, DiscordThread>> {
		const threads = new Map([...(await this.#active(server)), ...found.threads].map((each) => [each.id, each]));
		const unknown = new Set(found.messages.map((each) => each.channel_id));
		const asked = [...unknown]
			.filter((id) => !names.has(id) && !threads.has(id))
			.map((id) => this.#recently(`/channels/${id}`, NAMES_MS, { ...READING, doing: "opening a thread" }));
		for (const each of await Promise.allSettled(asked))
			if (each.status === "fulfilled") {
				const thread = each.value as DiscordThread;
				threads.set(thread.id, thread);
			}
		return threads;
	}

	/** Where channel or thread `channel` is; refused for a direct message (the connector covers none). */
	async #place(channel: ChannelId): Promise<Place> {
		const read = (await this.#recently(`/channels/${channel}`, NAMES_MS, {
			doing: "opening the channel",
			needs: "View Channel",
		})) as DiscordThread;
		if (read.guild_id === undefined)
			throw invalid("args", "discord: this is no channel of a server: direct messages are not covered");
		const thread = THREAD_TYPES.has(read.type);
		const [guildName, names] = await Promise.all([this.#guildName(read.guild_id), this.#names(read.guild_id)]);
		return {
			id: channel,
			name: read.name ?? "",
			type: read.type,
			guild: read.guild_id,
			guildName,
			last: read.last_message_id ?? undefined,
			// Cast: a channel's id, as Discord sent it.
			...(thread && read.parent_id
				? { parent: { channel: read.parent_id as ChannelId, name: names.get(read.parent_id) ?? "" } }
				: {}),
		};
	}

	/** The id of the member of `server` that `author` names: an id, a mention, or a name nobody else there has. */
	async #author(server: string, author: string): Promise<string> {
		const id = /^(?:<@!?)?([0-9]{15,20})>?$/.exec(author.trim())?.[1];
		if (id !== undefined) return id;
		const name = author.trim().replace(/^@/, "");
		const found = (await this.#get(
			`/guilds/${server}/members/search`,
			{ doing: "looking the author up", needs: "nothing" },
			new URLSearchParams({ query: name, limit: "10" }),
		)) as Member[];
		const people = found.flatMap(({ nick, user }) => (user === undefined ? [] : [{ nick, user }]));
		const exact = people.filter(({ nick, user }) =>
			[nick, user.global_name, user.username].some((each) => each?.toLowerCase() === name.toLowerCase()),
		);
		const [only, ...others] = exact.length > 0 ? exact : people;
		if (only === undefined)
			throw invalid("args", `discord: nobody in this server has a name starting with "${name}": give the user's id`);
		if (others.length > 0)
			throw invalid(
				"args",
				`discord: "${name}" may be ${[only, ...others]
					.map(({ nick, user }) => `${nick ?? nameOf(user)} (@${user.username}, ${user.id})`)
					.join(", ")}: give one's id`,
			);
		return only.user.id;
	}

	/** Whom `text`'s mentions name in `server`, as far as Discord says. */
	async #mentioned(server: string, text: string): Promise<PostDraft["names"]> {
		const { users, roles } = mentionsIn(text);
		const people = users.slice(0, NAMES_MAX).map(async (id) => {
			const member = (await this.#recently(`/guilds/${server}/members/${id}`, NAMES_MS, POSTING)) as Member;
			return { mention: `<@${id}>`, name: `@${member.nick ?? (member.user ? nameOf(member.user) : id)}` };
		});
		const known =
			roles.length === 0
				? []
				: ((await this.#recently(`/guilds/${server}/roles`, NAMES_MS, POSTING)) as { id: string; name: string }[]);
		const settled = await Promise.allSettled(people);
		return [
			// One Discord doesn't know pings nobody: it stays as written.
			...settled.flatMap((each) => (each.status === "fulfilled" ? [each.value] : [])),
			...known
				.filter((role) => roles.includes(role.id))
				.map((role) => ({ mention: `<@&${role.id}>`, name: `@${role.name}` })),
		];
	}

	async #guildName(server: string): Promise<string> {
		const guild = await this.#recently(`/guilds/${server}`, NAMES_MS, {
			doing: "opening the server",
			needs: "to be a member",
		});
		return (guild as { name: string }).name;
	}

	/** The channels of `server` the bot sees. */
	async #channels(server: string): Promise<readonly ListedChannel[]> {
		return (await this.#recently(`/guilds/${server}/channels`, NAMES_MS, {
			doing: "listing the channels",
			needs: "to be a member",
		})) as ListedChannel[];
	}

	/** The active threads of `server` the bot sees. */
	async #active(server: string): Promise<readonly DiscordThread[]> {
		return threadsIn(
			await this.#recently(`/guilds/${server}/threads/active`, THREADS_MS, {
				doing: "listing the threads",
				needs: "to be a member",
			}),
		);
	}

	/** The names of `server`'s channels and active threads, by id. */
	async #names(server: string): Promise<ReadonlyMap<string, string>> {
		const [channels, active] = await Promise.all([this.#channels(server), this.#active(server)]);
		return new Map([...channels, ...active].map((each) => [each.id, each.name ?? ""]));
	}

	#get(path: string, attempt: Attempt, query?: URLSearchParams): Promise<unknown> {
		return this.#try(attempt, () => this.#options.rest.get(path, query));
	}

	/** What Discord answers at `path`, at most `ms` old; asked once however often this call needs it. */
	#recently(path: string, ms: number, attempt: Attempt): Promise<unknown> {
		const asked = this.#asked.get(path);
		if (asked !== undefined) return asked;
		const { recent } = this.#options;
		const kept = recent.get(path);
		if (kept !== undefined) return Promise.resolve(kept);
		const answer = this.#get(path, attempt).then((value) => {
			recent.keep(path, value, ms);
			return value;
		});
		this.#asked.set(path, answer);
		return answer;
	}

	/** Runs `call`; a failure of it is a refusal of `attempt` in words. */
	async #try<T>(attempt: Attempt, call: () => Promise<T>): Promise<T> {
		try {
			return await call();
		} catch (error) {
			throw this.#refusal(error, (each) => refusalOf(each, attempt));
		}
	}

	/** `error` as `words` puts it; the call's own end (a Stop) as it is. */
	#refusal(error: unknown, words: (error: unknown) => string): Error {
		this.#options.context.abortSignal?.throwIfAborted();
		if (error instanceof DiscordError && error.status === 401) this.#options.refused();
		return invalid("args", `discord: ${words(error)}`);
	}
}

/** What Discord answered lately, by path: names and lists a script's calls ask for again and again. */
export class Recent {
	readonly #answers = new Map<string, { readonly until: number; readonly value: unknown }>();

	/** The answer kept at `path`; `undefined`: none, or too old. */
	get(path: string): unknown {
		const now = Date.now();
		for (const [each, { until }] of this.#answers) if (until <= now) this.#answers.delete(each);
		return this.#answers.get(path)?.value;
	}

	/** Keeps `value` at `path` for `ms`. */
	keep(path: string, value: unknown, ms: number): void {
		this.#answers.set(path, { until: Date.now() + ms, value });
	}
}

/** Between which messages a read is: after `from` and before `to`, or around one. */
type Range = {
	readonly from?: string | undefined;
	readonly to?: string | undefined;
	readonly around?: string | undefined;
};

/** A forum's own messages: none, only its threads have some. */
const NO_MESSAGES = { messages: [] as readonly ReadMessage[], more: false };

/**
 * `rows` within `WORDS_MAX`, and where the next page goes on: a read from a time on keeps the oldest and goes on after
 * them; any other keeps the newest and goes on before them; one around a message keeps those nearest to it.
 */
function within(
	page: { readonly more: boolean },
	rows: readonly MessageRow[],
	{ from, to, around }: Range,
): { readonly rows: MessageRow[]; readonly next?: { after?: string; before?: string } } {
	const kept = [...rows];
	let size = kept.reduce((sum, row) => sum + row.text.length, 0);
	let dropped = false;
	while (size > WORDS_MAX && kept.length > 1) {
		const at = kept.findIndex((row) => row.message === around);
		const last = around !== undefined ? kept.length - 1 - at >= at : from !== undefined;
		size -= (last ? kept.pop() : kept.shift())!.text.length;
		dropped = true;
	}
	if (around !== undefined || kept.length === 0 || !(page.more || dropped)) return { rows: kept };
	return {
		rows: kept,
		next:
			from !== undefined
				? { after: kept.at(-1)!.message, ...(to === undefined ? {} : { before: to }) }
				: { before: kept[0]!.message },
	};
}

/** How many there are in all, and where the page after `offset` and `limit` starts. */
function paged(total: number, offset: number, limit: number): { total: number; next?: { offset: number } } {
	return { total, ...(offset + limit < total ? { next: { offset: offset + limit } } : {}) };
}

/** The id everything from `value` on comes after: a message's own, or the one just before a time. */
function after(value: string): string {
	const bound = bounded(value);
	return bound.kind === "message" ? bound.id : earlier(bound.id);
}

/** The id everything before `value` comes before. */
function before(value: string): string {
	return bounded(value).id;
}

/** `value` as a bound; refused with the forms it may have. */
function bounded(value: string): NonNullable<ReturnType<typeof boundOf>> {
	const bound = boundOf(value, Date.now());
	if (bound === undefined) throw invalid("args", `discord: "${value}" is no bound: give ${BOUND_FORMS}`);
	return bound;
}

/** The id just before `id`. */
function earlier(id: string): string {
	return id === "0" ? id : String(BigInt(id) - 1n);
}

/** Whether `a` is later than `b`, by their ids. */
function later(a: string, b: string): boolean {
	return BigInt(a) > BigInt(b);
}

/** The people and roles `text` mentions, each once. */
function mentionsIn(text: string): { readonly users: string[]; readonly roles: string[] } {
	const ids = (pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map((match) => match[1]!))];
	return { users: ids(/<@!?([0-9]+)>/g), roles: ids(/<@&([0-9]+)>/g) };
}

/** The message `text` is posted as: a reply to `replyTo`, pinging only whom the text itself mentions. */
export function outgoing(text: string, replyTo: string | undefined, nonce: string): OutgoingMessage {
	const { users, roles } = mentionsIn(text);
	return {
		content: text,
		nonce,
		allowed_mentions: {
			parse: /@(everyone|here)\b/.test(text) ? ["everyone"] : [],
			// Discord takes at most 100 of each.
			users: users.slice(0, 100),
			roles: roles.slice(0, 100),
			// A reply pings its author only when the confirmed text mentions them.
			replied_user: false,
		},
		...(replyTo === undefined ? {} : { message_reference: { message_id: replyTo, fail_if_not_exists: true } }),
	};
}

/** The name people see `user` under. */
function nameOf(user: { readonly username: string; readonly global_name?: string | null }): string {
	return user.global_name ?? user.username;
}
