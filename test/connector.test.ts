// End-to-end connector tests through a real Roam session and a stand-in Discord. The connector lives in the session
// that opts in; the worker exercises the model-visible tools. Each case saves its own stand-in token.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	RequestInbox,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type ConnectorId, ConnectorKind } from "../connector-kind.ts";
import { snowflakeAt } from "../discord/inbound.ts";
import {
	DM,
	FORUM,
	GENERAL,
	GUILD,
	HOUR,
	NOW,
	OLD_THREAD,
	POST,
	pluginCopy,
	RELEASES,
	SECRET,
	THREAD,
	TOKEN,
	WORLD,
} from "./connector-world.ts";
import { FAKE_APPLICATION, FakeDiscord, type FakeOptions } from "./fake-discord.ts";

let plugin: string;
let t: TestServer;
let h: TestHarness;
let owner: PagePerson;

let connector: ConnectorId;
let discord: FakeDiscord;

before(async () => {
	plugin = await pluginCopy();
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [plugin] }, context);
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const makeAt = (workspace: WorkspaceId) => makeThing(things, ConnectorKind, inWorkspace(workspace), ctx);
		await refused(makeAt(await things.pi({}, ctx)), "forbidden");
		connector = (await makeAt(h.workspace)).thing;
	}, context);
	await h.held(connector, (held) => held.granted.has("use"), context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		if (plugin !== undefined) await rm(plugin, { recursive: true, force: true });
	}
});

beforeEach(() => start(WORLD));

afterEach(async () => {
	await discord?.close();
	delete process.env.PI_DISCORD_API_URL;
	delete process.env.PI_DISCORD_GATEWAY_URL;
});

/** A Discord of `options` for the case, the connector's token saved anew. */
async function start(options: FakeOptions, token = TOKEN): Promise<void> {
	await discord?.close();
	discord = await FakeDiscord.start(options);
	process.env.PI_DISCORD_API_URL = discord.api;
	process.env.PI_DISCORD_GATEWAY_URL = discord.gateway;
	await asOwner(async (ctx) => (await editing(ctx)).setToken({ token }, ctx));
	discord.requests.length = 0;
}

/** How a person opts their session in. */
const inWorkspace = (workspace: WorkspaceId) =>
	({ workspace, name: "Discord", input: {}, by: { kind: "person", person: owner.person } }) as const;

async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}

/** The connector as the owner edits it. */
async function editing(ctx: Ctx<PiRoamPrincipal>) {
	return withTicks(await ctx.get(ConnectorKind.contract, { workspace: h.workspace, thing: connector }), "edit")!;
}

/** Has the agent run `code` with `d` as the connector's tools; the script's text answer. */
async function script(code: string): Promise<string> {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						"const d = Object.fromEntries(['servers','channels','threads','archived_threads','search','read','post']" +
						".map((verb) => [verb, (args) => tools['badlogic__discord__connector__' + verb](args)]));\n" +
						code,
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	const { status } = await h.ask("Go.", context);
	assert.equal(status, "done");
	return h.results().at(-1)!.text;
}

/** What `code` returns. */
// biome-ignore lint/suspicious/noExplicitAny: each case reads the fields of the answer it asked for.
async function answerOf(code: string): Promise<any> {
	const text = await script(code);
	const at = text.search(/^[[{]/m);
	assert.notEqual(at, -1, text);
	return JSON.parse(text.slice(at));
}

/** The words tool call `call` is refused with. */
async function refusalOf(call: string): Promise<string> {
	return (
		await answerOf(`try { await ${call}; return { said: "" }; } catch (error) { return { said: String(error) }; }`)
	).said;
}

describe("servers, channels and threads", () => {
	it("lists the bot's servers and a server's channels in their order, a category as their group", async () => {
		const { found, seen } = await answerOf(
			`const found = await d.servers({}); return { found, seen: await d.channels({ server: found.servers[0].server }) };`,
		);
		assert.deepEqual(found, { bot: "Pi Bot", servers: [{ server: GUILD, name: "Test server" }] });
		assert.equal(seen.serverName, "Test server");
		assert.deepEqual(
			// biome-ignore lint/suspicious/noExplicitAny: the script's answer.
			seen.channels.map((each: any) => [each.name, each.type, each.category, each.activeThreads]),
			[
				["help", "forum", undefined, 1],
				["general", "text", "Main", 1],
				["releases", "announcement", "Main", 0],
			],
		);
		assert.equal(seen.channels[1].topic, "Anything");
		assert.equal(seen.channels[1].link, `https://discord.com/channels/${GUILD}/${GENERAL}`);
	});

	it("gives long lists in pages", async () => {
		const first = await answerOf(`return d.channels({ server: "${GUILD}", limit: 2 });`);
		assert.deepEqual([first.channels.length, first.total, first.next], [2, 3, { offset: 2 }]);
		const last = await answerOf(`return d.channels({ server: "${GUILD}", limit: 2, offset: 2 });`);
		assert.deepEqual([last.channels.length, last.next], [1, undefined]);
	});

	it("lists active threads, the last written in first, each with its channel, and a channel's archived ones", async () => {
		discord.write(THREAD, NOW - 2 * HOUR, "Ann", { content: "older" });
		discord.write(POST, NOW - HOUR, "Bob", { content: "newer" });
		discord.write(OLD_THREAD, NOW - 3 * HOUR, "Bob", { content: "tacos" });
		const { all, one, old } = await answerOf(
			`return { all: await d.threads({ server: "${GUILD}" }), one: await d.threads({ server: "${GUILD}", channel: "${GENERAL}", limit: 1 }), ` +
				`old: await d.archived_threads({ channel: "${GENERAL}" }) };`,
		);
		assert.deepEqual(
			// biome-ignore lint/suspicious/noExplicitAny: the script's answer.
			all.threads.map((each: any) => [each.name, each.parent.name, each.messages, each.archived]),
			[
				["It crashes", "help", 1, false],
				["Pricing", "general", 1, false],
			],
		);
		assert.deepEqual([one.threads.length, one.total], [1, 1]);
		assert.deepEqual([old.threads[0].name, old.threads[0].archived], ["Lunch", true]);
	});
});

describe("reading", () => {
	it("reads what a channel missed since a time, with who, where, when and a link, and the threads that went on", async () => {
		discord.write(GENERAL, NOW - 50 * HOUR, "Ann", { content: "too old" });
		const hello = discord.write(GENERAL, NOW - 20 * HOUR, "Ann", {
			content: "Hello <@90000000000000066> in <#100000000000000002>",
			mentions: [{ id: "90000000000000066", username: "bob", global_name: "Bob" }],
		});
		discord.write(GENERAL, NOW - 19 * HOUR, "Bob", {
			content: "Pricing?",
			thread: { id: THREAD, name: "Pricing", message_count: 7 },
		});
		discord.write(THREAD, NOW - 2 * HOUR, "Ann", { content: "9 dollars" });
		discord.write(OLD_THREAD, NOW - 3 * HOUR, "Bob", { content: "tacos" });
		const read = await answerOf(`return d.read({ channel: "${GENERAL}", after: "1d" });`);
		assert.deepEqual(
			[read.serverName, read.channelName, read.next, read.notice],
			["Test server", "general", undefined, undefined],
		);
		assert.deepEqual(read.messages[0], {
			message: hello,
			channel: GENERAL,
			channelName: "general",
			author: { user: "90000000000000065", name: "Ann", bot: false },
			at: new Date(NOW - 20 * HOUR).toISOString(),
			text: "Hello @Bob in #releases",
			attachments: [],
			link: `https://discord.com/channels/${GUILD}/${GENERAL}/${hello}`,
		});
		assert.equal(read.messages.length, 2);
		assert.deepEqual(read.messages[1].startedThread, { thread: THREAD, name: "Pricing", messages: 7 });
		// Both threads have newer messages, the archived one too.
		assert.deepEqual(
			// biome-ignore lint/suspicious/noExplicitAny: the script's answer.
			read.threads.map((each: any) => [each.thread, each.archived]),
			[
				[THREAD, false],
				[OLD_THREAD, true],
			],
		);
	});

	it("takes a plain time, and leaves out threads with nothing newer", async () => {
		discord.write(GENERAL, NOW - 5 * HOUR, "Ann", { content: "before" });
		discord.write(GENERAL, NOW - 2 * HOUR, "Ann", { content: "since" });
		discord.write(THREAD, NOW - 5 * HOUR, "Ann", { content: "quiet since" });
		const read = await answerOf(
			`return d.read({ channel: "${GENERAL}", after: "${new Date(NOW - 3 * HOUR).toISOString()}" });`,
		);
		assert.deepEqual(texts(read), ["since"]);
		assert.deepEqual(read.threads, []);
	});

	it("goes on from a time in pages until there is no more, within an end", async () => {
		for (let at = 1; at <= 5; at++) discord.write(GENERAL, NOW - (10 - at) * HOUR, "Ann", { content: `m${at}` });
		const pages = await answerOf(
			`const pages = []; let next = { after: "20h", before: "330m" }; ` +
				`while (next) { const page = await d.read({ channel: "${GENERAL}", limit: 2, ...next }); ` +
				"pages.push(page.messages.map((each) => each.text)); next = page.next; } return pages;",
		);
		// m5 is five hours old: the end leaves it out.
		assert.deepEqual(pages.flat(), ["m1", "m2", "m3", "m4"]);
	});

	it("reads the newest messages, and goes back in pages", async () => {
		for (let at = 1; at <= 5; at++) discord.write(GENERAL, NOW - (10 - at) * HOUR, "Ann", { content: `m${at}` });
		const [last, earlier] = await answerOf(
			`const last = await d.read({ channel: "${GENERAL}", limit: 2 }); ` +
				`return [last, await d.read({ channel: "${GENERAL}", limit: 2, ...last.next })];`,
		);
		assert.deepEqual(
			[texts(last), texts(earlier)],
			[
				["m4", "m5"],
				["m2", "m3"],
			],
		);
	});

	it("reads around a message", async () => {
		const ids = [1, 2, 3, 4, 5].map((at) =>
			discord.write(GENERAL, NOW - (10 - at) * HOUR, "Ann", { content: `m${at}` }),
		);
		const read = await answerOf(`return d.read({ channel: "${GENERAL}", around: "${ids[2]}", limit: 3 });`);
		assert.deepEqual(texts(read), ["m2", "m3", "m4"]);
		assert.match(await refusalOf(`d.read({ channel: "${GENERAL}", around: "${ids[2]}", after: "1d" })`), /around/);
	});

	it("reads a thread with its channel's name, its first message the one it was started from", async () => {
		discord.write(THREAD, NOW - 2 * HOUR, "Bob", {
			type: 21,
			referenced_message: {
				id: "1",
				channel_id: GENERAL,
				content: "Pricing?",
				author: { id: "2", username: "ann" },
			},
		});
		discord.write(THREAD, NOW - HOUR, "Bob", { content: "9 dollars" });
		const read = await answerOf(`return d.read({ channel: "${THREAD}" });`);
		assert.deepEqual(read.parent, { channel: GENERAL, name: "general" });
		assert.deepEqual([read.messages[0].text, read.messages[0].author.name], ["Pricing?", "ann"]);
		assert.deepEqual(read.messages[1].parent, { channel: GENERAL, name: "general" });
	});

	it("answers a forum with its posts", async () => {
		discord.write(POST, NOW - HOUR, "Bob", { content: "It crashes on start" });
		const read = await answerOf(`return d.read({ channel: "${FORUM}", after: "1d" });`);
		assert.deepEqual([read.messages, read.threads[0].name], [[], "It crashes"]);
	});

	it("writes out embeds, forwards, polls and replies, and names files", async () => {
		discord.write(RELEASES, NOW - HOUR, "Hook", {
			author: { id: "1", username: "github", bot: true },
			embeds: [
				{ title: "v1.2", url: "https://x.test/v1.2", description: "Fixes", fields: [{ name: "By", value: "Ann" }] },
			],
		});
		discord.write(RELEASES, NOW - HOUR + 1, "Bob", {
			type: 19,
			content: "Nice",
			referenced_message: { id: "5", channel_id: RELEASES, content: "v1.1", author: { id: "2", username: "ann" } },
			attachments: [{ filename: "a.png", url: "https://cdn.test/a.png", size: 12 }],
			message_snapshots: [{ message: { content: "from elsewhere" } }],
			poll: {
				question: { text: "Ship?" },
				answers: [{ poll_media: { text: "Yes" } }, { poll_media: { text: "No" } }],
			},
		});
		const { messages } = await answerOf(`return d.read({ channel: "${RELEASES}" });`);
		assert.equal(messages[0].text, "[embed] v1.2 https://x.test/v1.2\nFixes\nBy: Ann");
		assert.equal(messages[1].text, "Nice\n[forwarded] from elsewhere\n[poll] Ship? (Yes / No)");
		assert.deepEqual(messages[1].replyTo, { message: "5", author: "ann", text: "v1.1" });
		assert.deepEqual(messages[1].attachments, [{ name: "a.png", url: "https://cdn.test/a.png", size: 12 }]);
	});

	it("bounds an answer by its words, and goes on where it stopped", async () => {
		for (let at = 1; at <= 14; at++)
			discord.write(GENERAL, NOW - (20 - at) * HOUR, "Ann", { content: `${at} ${"x".repeat(5000)}` });
		const count = await answerOf(
			`const seen = []; let next = { after: "2d" }; let pages = 0; ` +
				`while (next) { const page = await d.read({ channel: "${GENERAL}", ...next }); pages++; ` +
				"seen.push(...page.messages.map((each) => Number(each.text.split(' ')[0]))); next = page.next; } return { seen, pages };",
		);
		assert.deepEqual(count.seen, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
		assert.equal(count.pages, 2);
	});

	it("says when a message has no text for want of the intent, and when the history may be closed to the bot", async () => {
		discord.write(GENERAL, NOW - HOUR, "Ann");
		assert.match((await answerOf(`return d.read({ channel: "${GENERAL}" });`)).notice, /Message Content Intent/);
		discord.refuse(new RegExp(`/channels/${GENERAL}/messages$`), 200, []);
		assert.match((await answerOf(`return d.read({ channel: "${GENERAL}" });`)).notice, /Read Message History/);
	});

	it("says when the threads could not be read", async () => {
		discord.write(GENERAL, NOW - HOUR, "Ann", { content: "hi" });
		discord.refuse(/threads\/archived/, 403, { message: "Missing Permissions", code: 50013 });
		const read = await answerOf(`return d.read({ channel: "${GENERAL}" });`);
		assert.deepEqual(texts(read), ["hi"]);
		assert.match(read.notice, /threads could not be read/);
	});

	it("refuses a direct message's channel, and a time it can't read", async () => {
		assert.match(await refusalOf(`d.read({ channel: "${DM}" })`), /direct messages are not covered/);
		assert.match(
			await refusalOf(`d.read({ channel: "${GENERAL}", after: "yesterday-ish" })`),
			/is no bound: give a time/,
		);
	});
});

describe("searching", () => {
	it("finds messages by text, author, channel and time, a thread's named with its channel", async () => {
		discord.write(GENERAL, NOW - 40 * HOUR, "Ann", { content: "pricing long ago" });
		discord.write(GENERAL, NOW - 5 * HOUR, "Bob", { content: "pricing by Bob" });
		discord.write(RELEASES, NOW - 4 * HOUR, "Ann", { content: "pricing in releases" });
		const id = discord.write(THREAD, NOW - 3 * HOUR, "Ann", { content: "The Pricing thread" });
		const found = await answerOf(
			`return d.search({ server: "${GUILD}", text: "pricing", author: "Ann", channels: ["${GENERAL}", "${THREAD}"], after: "1d", before: "1h" });`,
		);
		assert.deepEqual([found.total, texts(found)], [1, ["The Pricing thread"]]);
		assert.deepEqual(found.messages[0].parent, { channel: GENERAL, name: "general" });
		assert.deepEqual(
			[found.messages[0].channelName, found.messages[0].link],
			["Pricing", `https://discord.com/channels/${GUILD}/${THREAD}/${id}`],
		);
		assert.equal(found.messages[0].at, new Date(NOW - 3 * HOUR).toISOString());
	});

	it("names an archived thread, which no list of active ones has, with its channel", async () => {
		discord.write(OLD_THREAD, NOW - 3 * HOUR, "Bob", { content: "tacos" });
		const [hit] = (await answerOf(`return d.search({ server: "${GUILD}", text: "tacos" });`)).messages;
		assert.deepEqual([hit.channelName, hit.parent], ["Lunch", { channel: GENERAL, name: "general" }]);
	});

	it("gives its results in pages, in the order asked", async () => {
		for (let at = 1; at <= 5; at++) discord.write(GENERAL, NOW - (10 - at) * HOUR, "Ann", { content: `hit ${at}` });
		const [first, second] = await answerOf(
			`const ask = { server: "${GUILD}", text: "hit", order: "oldest", limit: 2 }; const first = await d.search(ask); ` +
				"return [first, await d.search({ ...ask, ...first.next })];",
		);
		assert.deepEqual([first.total, texts(first), texts(second)], [5, ["hit 1", "hit 2"], ["hit 3", "hit 4"]]);
	});

	it("asks which one when a name fits several people, and takes an id", async () => {
		discord.write(GENERAL, NOW - HOUR, "Bob", { content: "hit" });
		// The exact name wins over those it only starts.
		assert.equal((await answerOf(`return d.search({ server: "${GUILD}", author: "bob" });`)).total, 1);
		assert.match(await refusalOf(`d.search({ server: "${GUILD}", author: "bo" })`), /may be Bob .*Bobby/);
		assert.match(await refusalOf(`d.search({ server: "${GUILD}", author: "zed" })`), /nobody in this server/);
		assert.equal((await answerOf(`return d.search({ server: "${GUILD}", author: "90000000000000066" });`)).total, 1);
	});

	it("waits for an index that is not there yet", async () => {
		discord.write(GENERAL, NOW - HOUR, "Ann", { content: "hit" });
		discord.refuse(/messages\/search/, 202, { message: "Index not yet available.", code: 110000, retry_after: 0.1 });
		assert.equal((await answerOf(`return d.search({ server: "${GUILD}", text: "hit" });`)).total, 1);
		assert.equal(discord.requests.filter((each) => each.includes("/messages/search")).length, 2);
	});

	it("says to try again when the index takes too long", async () => {
		discord.refuse(/messages\/search/, 202, { message: "Index not yet available.", code: 110000, retry_after: 60 });
		assert.match(await refusalOf(`d.search({ server: "${GUILD}", text: "hit" })`), /still indexing.*try again/);
	});

	it("says why Discord refuses it", async () => {
		discord.refuse(/messages\/search/, 403, { message: "Missing Access", code: 50001 });
		assert.match(
			await refusalOf(`d.search({ server: "${GUILD}", text: "hit" })`),
			/Read Message History.*Message Content Intent/,
		);
		discord.refuse(/messages\/search/, 403, { message: "Bots cannot use this endpoint", code: 20001 });
		assert.match(await refusalOf(`d.search({ server: "${GUILD}", text: "hit" })`), /doesn't let this bot search/);
	});
});

describe("what Discord refuses", () => {
	it("waits out a short rate limit, and says how long a long one takes", async () => {
		discord.write(GENERAL, NOW - HOUR, "Ann", { content: "hi" });
		discord.refuse(/messages$/, 429, { message: "You are being rate limited.", retry_after: 0.05 });
		assert.deepEqual(texts(await answerOf(`return d.read({ channel: "${GENERAL}" });`)), ["hi"]);
		discord.refuse(/messages$/, 429, { message: "You are being rate limited.", retry_after: 120 });
		assert.match(await refusalOf(`d.read({ channel: "${GENERAL}" })`), /rate limit: try again in 120 seconds/);
	});

	it("says a channel is closed to the bot, gone, or its server left", async () => {
		discord.refuse(/messages$/, 403, { message: "Missing Access", code: 50001 });
		assert.match(await refusalOf(`d.read({ channel: "${GENERAL}" })`), /up to the Discord server's admins/);
		assert.match(await refusalOf(`d.read({ channel: "123456789012345678" })`), /no longer in that server/);
	});

	it("says the token is refused, in the tool's answer and on the connector", async () => {
		discord.refuse(/.*/, 401, { message: "401: Unauthorized", code: 0 }, 100);
		assert.match(await refusalOf(`d.servers({})`), /refused the bot's token.*Settings/);
		await asOwner(async (ctx) => {
			const { status } = await editing(ctx);
			await until(status, (now) => now.kind === "failed" && now.why === "token", within("the token refused", ctx));
		});
	});

	it("says Discord can't be reached", async () => {
		process.env.PI_DISCORD_API_URL = "http://127.0.0.1:1/api/v10";
		assert.match(await refusalOf(`d.servers({})`), /can't be reached now/);
	});
});

describe("posting", () => {
	it("asks nobody about a post that can't be: a blank one, one too long, a forum's, a reply to nothing", async () => {
		assert.match(await refusalOf(`d.post({ channel: "${GENERAL}", text: "  " })`), /blank/);
		assert.notEqual(await refusalOf(`d.post({ channel: "${GENERAL}", text: "x".repeat(2001) })`), "");
		assert.match(await refusalOf(`d.post({ channel: "${FORUM}", text: "Hi" })`), /is a forum/);
		const gone = snowflakeAt(NOW);
		assert.match(await refusalOf(`d.post({ channel: "${GENERAL}", text: "Hi", replyTo: "${gone}" })`), /reply/);
		assert.equal(await asOwner(async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx)), 0);
	});
});

describe("the token", () => {
	it("is in no answer, state, prompt or error", async () => {
		const seen: string[] = [];
		discord.write(GENERAL, NOW - HOUR, "Ann", { content: "hi" });
		seen.push(await script(`return [await d.servers({}), await d.read({ channel: "${GENERAL}" })];`));
		discord.refuse(/.*/, 401, { message: "401: Unauthorized", code: 0 }, 100);
		seen.push(await refusalOf("d.servers({})"));
		seen.push(...h.sections().values());
		await asOwner(async (ctx) => {
			const edit = await editing(ctx);
			seen.push(JSON.stringify([edit.status.value, edit.token.value, edit.servers.value]));
			// One that can't be a header's value is refused before anything reads it, unnamed.
			await assert.rejects(edit.setToken({ token: `${TOKEN}\n` }, ctx), (error: unknown) => {
				seen.push(String(error), JSON.stringify(error));
				return true;
			});
		});
		for (const text of seen) assert.equal(text.includes(SECRET), false, text.slice(0, 300));
		assert.deepEqual(
			h.errors.map(String).filter((each) => each.includes(SECRET)),
			[],
		);
	});

	it("says how the bot stands: its servers, a switched-off intent, a bot nobody else may add", async () => {
		await start({ ...WORLD, flags: 0, publicBot: false, joined: false });
		await asOwner(async (ctx) => {
			const edit = await editing(ctx);
			const status = await until(edit.status, (now) => now.kind === "connected", within("connected", ctx));
			assert.deepEqual(status, {
				kind: "connected",
				user: "Pi Bot",
				application: FAKE_APPLICATION,
				content: false,
				publicBot: false,
			});
			assert.deepEqual(edit.servers.value, []);
			// The invite authorized meanwhile: seen at the next check.
			discord.join();
			await edit.check({}, ctx);
			await until(edit.servers, (servers) => servers.length === 1, within("the server", ctx));
		});
	});

	it("is people's to set: the agents have the tools' members and no way to a token", async () => {
		await asAgents(async (ctx) => {
			const ref = await ctx.get(ConnectorKind.contract, { workspace: h.workspace, thing: connector });
			assert.equal(ref.setToken, undefined);
			assert.notEqual(ref.search, undefined);
		});
	});

	it("may be wrong: the connector says so", async () => {
		await start(WORLD, "wrong");
		await asOwner(async (ctx) => {
			await until(
				(await editing(ctx)).status,
				(now) => now.kind === "failed" && now.why === "token",
				within("the token refused", ctx),
			);
		});
	});
});

it("has no tools in an unconfigured session and opens no Discord listener even with a token", async () => {
	const quiet = await testHarness(t, { plugins: [plugin] }, context);
	try {
		const code = `return Object.keys(tools).filter(name => name.startsWith("badlogic__discord__"));`;
		const expectNoTools = async () => {
			quiet.respond([
				fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
				fauxAssistantMessage([fauxText("Done.")]),
			]);
			assert.equal((await quiet.ask("Check tools.", context)).status, "done");
			assert.match(quiet.results().at(-1)!.text, /\[\]$/);
		};
		await expectNoTools();
		assert.match(await script(code), /badlogic__discord__connector__servers/);

		// Even a credential moved to Global by an admin must not grant an inherited opt-in.
		const top = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		await asOwner(async (ctx) => {
			const move = withTicks(await ctx.get(Workspace, { workspace: top }), "move")!;
			await move.moveThing({ thing: connector, from: h.workspace }, ctx);
		});
		await quiet.held(connector, (held) => held.depth > 0 && held.granted.has("use"), context);
		await expectNoTools();
		await quiet.host.root(async (ctx) => {
			const ref = withTicks(
				await ctx.get(ConnectorKind.contract, { workspace: quiet.workspace, thing: connector }),
				"use",
			)!;
			await refused(ref.listServers({}, ctx), "forbidden");
		}, context);
		// Moving the same configured Thing into a different session may give it Use, but never activates it.
		await asOwner(async (ctx) => {
			const move = withTicks(await ctx.get(Workspace, { workspace: quiet.workspace }), "move")!;
			await move.moveThing({ thing: connector, from: top }, ctx);
		});
		await quiet.held(connector, (held) => held.depth === 0 && held.granted.has("use"), context);
		await expectNoTools();
		await quiet.host.root(async (ctx) => {
			const ref = withTicks(
				await ctx.get(ConnectorKind.contract, { workspace: quiet.workspace, thing: connector }),
				"use",
			)!;
			await assert.rejects(ref.listServers({}, ctx), /connector belongs to another session/);
		}, context);
		assert.deepEqual(discord.requests, []);
		assert.equal(discord.connections, 0);
	} finally {
		await quiet.close(context);
	}
});

/** The words of an answer's messages. */
function texts(answer: { readonly messages: readonly { readonly text: string }[] }): string[] {
	return answer.messages.map((each) => each.text);
}

/** Runs `fn` as the session's own agents, over its worker's link. */
function asAgents<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return h.host.root(fn, context);
}
