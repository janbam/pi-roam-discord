// Connector HTTP: the approved payload, bounded retry decisions, and visible Discord refusals.

import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import { DiscordError, Rest } from "../discord/rest.ts";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

let calls: Call[];
let answers: Response[];
let slept: number[];
let rest: Rest;

beforeEach(() => {
	calls = [];
	answers = [];
	slept = [];
	rest = new Rest({
		token: "t0k3n",
		url: "https://discord.test/api/v10",
		fetch: (async (url: string, init: RequestInit) => {
			calls.push({
				url,
				method: init.method ?? "GET",
				headers: init.headers as Record<string, string>,
				body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
			});
			return answers.shift() ?? Response.json({ id: String(calls.length) });
		}) as typeof fetch,
		sleep: async (ms) => {
			slept.push(ms);
		},
	});
});

/** The single message and stable nonce approved for this send. */
const MESSAGE = {
	content: "hi",
	nonce: "approval-1",
	allowed_mentions: { parse: [], users: [], roles: [], replied_user: false },
} as const;

it("posts the approved message with the bot token and enforced nonce", async () => {
	assert.equal(await rest.send("42", MESSAGE), "1");
	assert.deepEqual(calls, [
		{
			url: "https://discord.test/api/v10/channels/42/messages",
			method: "POST",
			headers: {
				authorization: "Bot t0k3n",
				"content-type": "application/json",
				"user-agent": "DiscordBot (https://github.com/janbam/pi-roam-discord, 0.1.0)",
			},
			body: { ...MESSAGE, enforce_nonce: true },
		},
	]);
});

it("waits out a rate limit as long as Discord says, then posts", async () => {
	answers.push(Response.json({ message: "You are being rate limited.", retry_after: 1.5 }, { status: 429 }));
	await rest.send("42", MESSAGE);
	assert.deepEqual(slept, [1500]);
	assert.equal(calls.length, 2);
});

it("retries a read after a server error", async () => {
	answers.push(new Response("oops", { status: 502 }));
	await rest.get("/channels/42");
	assert.equal(calls.length, 2);
});

it("surfaces the first ambiguous send instead of retrying it", async () => {
	// A later refusal would say nothing about whether Discord accepted the first attempt.
	answers.push(new Response("oops", { status: 502 }), new Response("denied", { status: 403 }));
	await assert.rejects(
		rest.send("42", {
			content: "hi",
			nonce: "notice-1",
			allowed_mentions: { parse: [], users: [], roles: [], replied_user: false },
		}),
		{ status: 502 },
	);
	assert.equal(calls.length, 1);
});

it("throws a refusal with Discord's words", async () => {
	answers.push(Response.json({ message: "Missing Permissions", code: 50013 }, { status: 403 }));
	await assert.rejects(rest.send("42", MESSAGE), (error: unknown) => {
		assert.ok(error instanceof DiscordError);
		assert.equal(error.status, 403);
		assert.match(error.message, /Missing Permissions/);
		return true;
	});
});
