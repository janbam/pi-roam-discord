// Token-bound HTTP for connector reads and confirmed sends. Retry bounded rate limits; retry a 5xx only for reads,
// since Discord may already have accepted a write. Fetch and the pause are handed in for deterministic tests.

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

/** A channel as Discord answers it (the fields the connector reads). */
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
					...(body === undefined ? {} : { "content-type": "application/json" }),
					"user-agent": "DiscordBot (https://github.com/janbam/pi-roam-discord, 0.1.0)",
				},
				...(body === undefined ? {} : { body: JSON.stringify(body) }),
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
