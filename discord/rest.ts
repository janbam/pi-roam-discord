// One bot's calls to Discord's HTTP API (v10): post a message (split into Discord's 2000 characters, pinging nobody),
// show "typing…", read a channel; for the connector, any read (`get`) and one message exactly as given (`send`). A rate
// limit (429) waits as long as Discord says (up to `waitMax`) and tries again. Only reads retry a server error;
// for a write, that error leaves its outcome unknown. Nothing of Pi Roam's: `fetch` and the pause are handed in, so a
// test drives it with fakes.

import { chunks, MESSAGE_MAX } from "./chunks.ts";
import { type DiscordMessage, later } from "./inbound.ts";

/** Discord's API address. */
export const API_URL = "https://discord.com/api/v10";

/** What a REST client is made with. */
export type RestOptions = {
	readonly token: string;
	/** The API's address (`API_URL`). */
	readonly url: string;
	readonly fetch: typeof fetch;
	readonly sleep: (ms: number) => Promise<void>;
	/** The longest rate limit waited out, in ms: a longer one is refused (`retryAfter` says it). Left out: any. */
	readonly waitMax?: number;
};

/** A channel as Discord answers it (the fields the bridge reads). */
export type DiscordChannel = {
	readonly id: string;
	readonly type: number;
	readonly name?: string | null;
	readonly guild_id?: string;
	readonly parent_id?: string | null;
};

/** A refusal from Discord: its HTTP status and words, its error code (`0`: none), and a rate limit's wait in seconds. */
export class DiscordError extends Error {
	readonly status: number;
	readonly code: number;
	readonly retryAfter: number;

	constructor(status: number, message: string, code = 0, retryAfter = 0) {
		super(`discord: ${status} ${message}`);
		this.status = status;
		this.code = code;
		this.retryAfter = retryAfter;
	}
}

/** One message as `send` posts it: whom it may ping is said id by id, nobody else is. */
export type OutgoingMessage = {
	readonly content: string;
	/** At most 25 characters: a second message with it within a few minutes is the first one again. */
	readonly nonce: string;
	readonly allowed_mentions: {
		readonly parse: readonly "everyone"[];
		readonly users: readonly string[];
		readonly roles: readonly string[];
		readonly replied_user: false;
	};
	readonly message_reference?: { readonly message_id: string; readonly fail_if_not_exists: true };
};

/** How often a call is tried at most (rate limits and server errors). */
const TRIES = 5;

/** One bot's REST client (see the file's head). */
export class Rest {
	readonly #options: RestOptions;

	constructor(options: RestOptions) {
		this.#options = options;
	}

	/**
	 * Posts `text` to channel `channel` as one message per chunk, in order, the first one a reply to message `replyTo`
	 * when given (still posted when that message is gone); answers the messages' ids. The agent's `<@id>` pings that
	 * user, never a role or @everyone.
	 */
	async post(channel: string, text: string, replyTo?: string): Promise<string[]> {
		const ids: string[] = [];
		for (const [at, content] of chunks(text, MESSAGE_MAX).entries()) {
			const answer = (await this.#call("POST", `/channels/${channel}/messages`, {
				content,
				allowed_mentions: { parse: ["users"], replied_user: true },
				...(at === 0 && replyTo !== undefined
					? { message_reference: { message_id: replyTo, fail_if_not_exists: false } }
					: {}),
			})) as { id?: string };
			if (answer.id !== undefined) ids.push(answer.id);
		}
		return ids;
	}

	/** Posts file `name` (`data`) with `text` to channel `channel`, pinging nobody; answers the message's id. */
	async postFile(channel: string, name: string, data: Uint8Array, text: string): Promise<string> {
		const form = new FormData();
		form.set(
			"payload_json",
			JSON.stringify({ content: text.slice(0, MESSAGE_MAX), allowed_mentions: { parse: [] } }),
		);
		// Copied into a plain ArrayBuffer: what a Blob takes.
		form.set("files[0]", new Blob([new Uint8Array(data)]), name);
		const answer = (await this.#call("POST", `/channels/${channel}/messages`, form)) as { id?: string };
		return answer.id ?? "";
	}

	/** Shows "typing…" in channel `channel` (for about 10 s). */
	async typing(channel: string): Promise<void> {
		await this.#call("POST", `/channels/${channel}/typing`, undefined);
	}

	/** Up to `limit` (at most 100) messages of channel `channel` before message `before`, newest first. */
	async messagesBefore(channel: string, before: string, limit: number): Promise<DiscordMessage[]> {
		const query = new URLSearchParams({ before, limit: String(Math.min(100, limit)) });
		const page = (await this.#call("GET", `/channels/${channel}/messages?${query}`, undefined)) as DiscordMessage[];
		return Array.isArray(page) ? [...page].sort((a, b) => (later(a.id, b.id) ? -1 : 1)) : [];
	}

	/** Channel `channel` as Discord answers it. */
	async channel(channel: string): Promise<DiscordChannel> {
		return (await this.#call("GET", `/channels/${channel}`, undefined)) as DiscordChannel;
	}

	/** What Discord answers at `path` (a trust boundary: its caller reads the fields it names). */
	get(path: string, query?: URLSearchParams): Promise<unknown> {
		return this.#call("GET", query === undefined || query.size === 0 ? path : `${path}?${query}`, undefined);
	}

	/** Posts `message` to channel `channel` as it is, once (its nonce); answers its id. */
	async send(channel: string, message: OutgoingMessage): Promise<string> {
		const answer = (await this.#call("POST", `/channels/${channel}/messages`, {
			...message,
			enforce_nonce: true,
		})) as { id: string };
		return answer.id;
	}

	async #call(method: "GET" | "POST", path: string, body: unknown): Promise<unknown> {
		for (let attempt = 1; ; attempt++) {
			const response = await this.#options.fetch(`${this.#options.url}${path}`, {
				method,
				headers: {
					authorization: `Bot ${this.#options.token}`,
					...(body === undefined || body instanceof FormData ? {} : { "content-type": "application/json" }),
					"user-agent": "DiscordBot (https://github.com/badlogic/pi-roam-discord, 0.1.0)",
				},
				...(body === undefined ? {} : { body: body instanceof FormData ? body : JSON.stringify(body) }),
			});
			if (response.status === 204) return {};
			// Trust boundary: Discord's JSON, read for the fields named.
			const answer = (await response.json().catch(() => ({}))) as {
				message?: string;
				code?: number;
				retry_after?: number;
			};
			if (response.ok) return answer;
			const { waitMax = Number.POSITIVE_INFINITY } = this.#options;
			if (attempt < TRIES && response.status === 429 && (answer.retry_after ?? 1) * 1000 <= waitMax) {
				await this.#options.sleep(Math.ceil((answer.retry_after ?? 1) * 1000));
				continue;
			}
			// A write may have landed despite a 5xx. Preserve that uncertainty for the caller.
			if (method === "GET" && attempt < TRIES && response.status >= 500) {
				await this.#options.sleep(1000 * attempt);
				continue;
			}
			throw new DiscordError(
				response.status,
				answer.message ?? response.statusText,
				answer.code,
				answer.retry_after,
			);
		}
	}
}
