// The Discord connectors on the server (`DiscordConnectors`, one per Pi): each one's token in Secrets, how it stands as
// Discord said last, what its methods read from Discord, and the posts people confirmed. It asks Discord only within a
// call: an agent's, or its Settings' (`check`); no connection stays open, so a bot thing with the same token is
// undisturbed.
//
// - The token is read from Secrets for one call at a time. The rows keep Secrets' token for it, never the value, and no
//   answer, status, error or log holds it.
// - A post goes out only from a request a person resolved (`PostRequest`), read here from the request's own outcome: the
//   caller names the request and nothing else. Each request posts once: it is marked before Discord is asked, and a
//   post cut off half-way is never sent again.
// - It checks no caller: the things layer admits the kind's callers.

import { createHash } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import {
	arr,
	bool,
	type Ctx,
	checkValue,
	eq,
	type FacetHost,
	invalid,
	isChordError,
	type JsonValue,
	map,
	method,
	obj,
	type PiRoamPrincipal,
	query,
	type RequestId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { Client, Recent } from "./connector-client.ts";
import {
	ArchivedThreadsAnswer,
	ChannelsAnswer,
	ConfirmingRequest,
	ConnectorId,
	ConnectorServer,
	ConnectorStatus,
	ConnectorToken,
	DraftPost,
	ListArchivedThreads,
	ListChannels,
	ListThreads,
	PostDraft,
	PostOutcome,
	ReadAnswer,
	ReadMessages,
	Search,
	SearchAnswer,
	ThreadsAnswer,
} from "./connector-kind.ts";
import { linkOf } from "./discord/message-row.ts";
import { API_URL, DiscordError, Rest } from "./discord/rest.ts";
import { discordPlugin } from "./plugin.ts";
import { ConfirmedPost } from "./post-request.ts";

/** One connector as its kind shows it. */
export const ConnectorView = obj({ status: ConnectorStatus, token: bool(), servers: arr(ConnectorServer) });

/** One connector as its kind shows it (see `ConnectorView`). */
export type ConnectorView = Static<typeof ConnectorView>;

const Which = { connector: ConnectorId };

/** The connectors (see the file's head); each method is the kind's, its connector named. */
export const DiscordConnectors = discordPlugin.local("connectors", {
	version: 1,
	params: {},
	members: {
		views: map(ConnectorView),
		check: method(obj(Which)),
		setToken: method(obj({ ...Which, token: ConnectorToken })),
		clear: method(obj(Which)),
		listServers: method(obj(Which), obj({ bot: str(), servers: arr(ConnectorServer) })),
		listChannels: method(obj({ ...Which, args: ListChannels }), ChannelsAnswer),
		listThreads: method(obj({ ...Which, args: ListThreads }), ThreadsAnswer),
		listArchivedThreads: method(obj({ ...Which, args: ListArchivedThreads }), ArchivedThreadsAnswer),
		search: method(obj({ ...Which, args: Search }), SearchAnswer),
		readMessages: method(obj({ ...Which, args: ReadMessages }), ReadAnswer),
		draftPost: method(obj({ ...Which, args: DraftPost }), PostDraft),
		post: method(obj({ ...Which, request: ConfirmingRequest }), PostOutcome),
	},
});

/** One row per connector with a token: the token's key in Secrets. */
const Connectors = discordPlugin.table("connector-tokens", {
	version: 1,
	columns: { connector: ConnectorId, token: str() },
	key: ["connector"],
});

/** One row per confirmed request that was posted, or began to be: the message's id and link (`""`: not known). */
const Posts = discordPlugin.table("connector-posts", {
	version: 1,
	columns: { connector: ConnectorId, request: str<RequestId>(), message: str(), link: str() },
	key: ["connector", "request"],
});

/** How many connectors a Pi has at most here. */
const CONNECTORS_MAX = 1_000;

/** How long one call asks Discord in all, and the longest rate limit it waits out. */
const CALL_MS = 60_000;
const WAIT_MAX_MS = 15_000;

/** What Discord said last of the bot whose token Secrets keeps under `secret`. */
type Known = {
	readonly secret: string;
	readonly status: ConnectorStatus;
	readonly servers: readonly ConnectorServer[];
};

/** Serves `DiscordConnectors` on `host`. */
export function serveConnectors(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DiscordConnectors, (_params, self) => {
		const connectors = self.table(Connectors);
		const posts = self.table(Posts);
		const rows = self.query(connectors, query(Connectors), CONNECTORS_MAX);
		const secrets = self.get(Secrets, {});
		const known = self.writable<Readonly<Record<string, Known>>>({});
		/** What Discord answered lately, by the token's key in Secrets: another token knows nothing of it. */
		const recent = self.open(
			async () => new Map<string, Recent>(),
			(kept) => kept.clear(),
		);

		const secretOf = async (connector: ConnectorId, ctx: Ctx<PiRoamPrincipal>): Promise<string> =>
			(await self.tx((tx) => tx.get(connectors, { connector }), ctx))?.token ?? "";

		const note = (connector: ConnectorId, now: Known) => known.set({ ...known.value, [connector]: now });

		/** Notes that Discord refused the token kept under `secret`. */
		const refuse = (connector: ConnectorId, secret: string) =>
			note(connector, { secret, status: { kind: "failed", why: "token", detail: "" }, servers: [] });

		/** A client of connector `connector`'s bot for one call, and its token's key; refused while it has no token. */
		const open = async (connector: ConnectorId, ctx: Ctx<PiRoamPrincipal>) => {
			const secret = await secretOf(connector, ctx);
			if (secret === "")
				throw invalid(
					"args",
					"discord: this Discord connector has no bot token yet: a person pastes one in its Settings",
				);
			let token: string;
			try {
				token = await withSecret(
					secrets,
					{ thing: connector, token: secret },
					(value) => new TextDecoder().decode(value),
					ctx,
				);
			} catch (error) {
				if (!valueUnavailable(error)) throw error;
				throw invalid("args", "discord: Pi can't read the stored bot token: a person pastes it again in Settings");
			}
			const ends = [AbortSignal.timeout(CALL_MS), ...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal])];
			const signal = AbortSignal.any(ends);
			const sleep = (ms: number) => pause(ms, undefined, { signal });
			const kept = recent.value.get(secret) ?? new Recent();
			recent.value.set(secret, kept);
			const client = new Client({
				rest: new Rest({
					token,
					url: process.env.PI_DISCORD_API_URL ?? API_URL,
					fetch: (url, init) => fetch(url, { ...init, signal }),
					sleep,
					waitMax: WAIT_MAX_MS,
				}),
				recent: kept,
				sleep,
				refused: () => refuse(connector, secret),
				context: ctx,
			});
			return { client, secret };
		};

		/** Asks Discord how `connector`'s bot stands; a failure is its status, never thrown (but the call's own end). */
		const check = async (connector: ConnectorId, ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
			const secret = await secretOf(connector, ctx);
			if (secret === "") return;
			try {
				const { client } = await open(connector, ctx);
				const [bot, servers] = await Promise.all([client.bot(), client.servers()]);
				note(connector, { secret, status: { kind: "connected", ...bot }, servers });
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				const now = known.value[connector];
				// A refused token noted itself as such.
				if (now?.secret === secret && now.status.kind === "failed" && now.status.why === "token") return;
				const detail = isChordError(error) ? error.message.replace(/^discord: /, "").slice(0, 1000) : "";
				note(connector, { secret, status: { kind: "failed", why: "other", detail }, servers: [] });
			}
		};

		// Secrets of a connector other than its token now (a save cancelled half-way) go at the start.
		self.onLive(async (ctx) => {
			const all = await self.tx((tx) => tx.page(connectors, query(Connectors), CONNECTORS_MAX), ctx);
			for (const { connector, token } of all.items)
				await secrets.keepOnly({ thing: connector, tokens: token === "" ? [] : [token] }, ctx);
		});

		return {
			views: self.derive([rows, known], ([list, now]) =>
				Object.fromEntries(list.map((row) => [row.connector, viewOf(row.token, now[row.connector])])),
			),
			check: async ({ connector }, ctx) => {
				await check(connector, ctx);
				return null;
			},
			setToken: async ({ connector, token }, ctx) => {
				const value = new TextEncoder().encode(token);
				let secret: string;
				try {
					secret = await secrets.put({ thing: connector, value }, ctx);
				} finally {
					value.fill(0);
				}
				let before: string;
				try {
					before = await self.tx(async (tx) => {
						const row = await tx.get(connectors, { connector });
						tx.put(connectors, { connector, token: secret });
						return row?.token ?? "";
					}, ctx);
				} catch (error) {
					await secrets.remove({ thing: connector, token: secret }, ctx);
					throw error;
				}
				if (before !== "") {
					recent.value.delete(before);
					await secrets.remove({ thing: connector, token: before }, ctx);
				}
				await check(connector, ctx);
				return null;
			},
			clear: async ({ connector }, ctx) => {
				const secret = await secretOf(connector, ctx);
				recent.value.delete(secret);
				await self.tx(async (tx) => {
					tx.delete(connectors, { connector });
					tx.deleteWhere(posts, (row) => eq(row.connector, connector));
				}, ctx);
				const { [connector]: _gone, ...others } = known.value;
				known.set(others);
				return null;
			},
			listServers: async ({ connector }, ctx) => (await open(connector, ctx)).client.listServers(),
			listChannels: async ({ connector, args }, ctx) => (await open(connector, ctx)).client.listChannels(args),
			listThreads: async ({ connector, args }, ctx) => (await open(connector, ctx)).client.listThreads(args),
			listArchivedThreads: async ({ connector, args }, ctx) =>
				(await open(connector, ctx)).client.listArchivedThreads(args),
			search: async ({ connector, args }, ctx) => (await open(connector, ctx)).client.search(args),
			readMessages: async ({ connector, args }, ctx) => (await open(connector, ctx)).client.readMessages(args),
			draftPost: async ({ connector, args }, ctx) => (await open(connector, ctx)).client.draft(connector, args),
			post: async ({ connector, request }, ctx) => {
				const outcome = (await ctx.get(RequestOutcomeOf, { request })).outcome.value;
				switch (outcome.kind) {
					case "open":
					case "expired":
						return { kind: outcome.kind };
					case "gone":
					case "closed":
						return { kind: "closed" };
					case "declined":
						return { kind: "declined", ...(outcome.why === undefined ? {} : { said: outcome.why }) };
					case "resolved":
						break;
				}
				const confirmed = confirmedIn(outcome.result, connector);
				// A prior send's receipt remains true even if the connector's credentials have changed.
				const key = { connector, request };
				const recorded = await self.tx((tx) => tx.get(posts, key), ctx);
				if (recorded !== undefined) return receiptOf(recorded, confirmed.text);

				// Verify the sender with the same credential the client will use for the new post.
				const { client } = await open(connector, ctx);
				if (confirmed.botId === undefined || (await client.identity()).id !== confirmed.botId)
					throw invalid("args", "discord: the bot no longer matches this approval; ask for a new approval");
				const guild = await client.guildOf(confirmed.channel);

				// Claim the send atomically; another caller may have claimed it during the Discord checks.
				const before = await self.tx(async (tx) => {
					const row = await tx.get(posts, key);
					if (row === undefined) tx.put(posts, { ...key, message: "", link: "" });
					return row;
				}, ctx);
				if (before !== undefined) return receiptOf(before, confirmed.text);
				let message: string;
				try {
					message = await client.send(confirmed, nonceOf(request));
				} catch (error) {
					// Refused by Discord: nothing was posted. Any other end leaves it open whether it was.
					if (!(error instanceof DiscordError) || error.status >= 500) throw unsure();
					await self.tx(async (tx) => tx.delete(posts, key), ctx);
					throw client.postRefusal(error);
				}
				const link = linkOf(guild, confirmed.channel, message);
				await self.tx(async (tx) => tx.update(posts, key, { message, link }), ctx);
				return { kind: "posted", message, link, text: confirmed.text };
			},
		};
	});
}

/** A connector's view from its token's key in Secrets (`""`: none) and what Discord said last of that token's bot. */
function viewOf(secret: string, known: Known | undefined): ConnectorView {
	if (secret === "") return { status: { kind: "no-token" }, token: false, servers: [] };
	if (known?.secret !== secret) return { status: { kind: "unchecked" }, token: true, servers: [] };
	return { status: known.status, token: true, servers: [...known.servers] };
}

/**
 * The post `result` confirms through `connector`. A request's result is whatever its type answers, so another type's,
 * or another connector's, confirms none.
 */
function confirmedIn(result: JsonValue, connector: ConnectorId): ConfirmedPost {
	// Cast: checked against its schema right here.
	const confirmed = checkValue(ConfirmedPost, result) === undefined ? (result as ConfirmedPost) : undefined;
	if (confirmed?.connector !== connector)
		throw invalid("args", "discord: this request confirms no post through this connector");
	return confirmed;
}

/** Returns a recorded receipt, or refuses to send again when the record has no Discord message ID. */
function receiptOf({ message, link }: { message: string; link: string }, text: string): PostOutcome {
	if (message === "") throw unsure();
	return { kind: "posted", message, link, text };
}

/** A post that was sent off, its outcome unknown. */
function unsure(): Error {
	return invalid(
		"args",
		"discord: the message may or may not have been posted (Discord's answer never came): read the channel to see, " +
			"before you ask for it again",
	);
}

/** Request `request`'s nonce: Discord takes a second message with it as the first one. */
function nonceOf(request: RequestId): string {
	return createHash("sha256").update(request).digest("base64url").slice(0, 25);
}
