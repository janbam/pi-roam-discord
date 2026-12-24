// A post through the Discord connector, end to end: a real server with a real session worker whose agent calls `post` on
// the test model, a stand-in Discord, and the owner answering the question as its card and the Inbox do. Nothing is
// posted before the answer; a yes posts exactly the text confirmed, the agent's or the person's edit, once, pinging only
// whom it mentions; a decline posts nothing and tells the agent; an answer naming another place is refused; the server
// posts for no request a person didn't confirm it in, whoever asks past the tool. Also a question answered after a
// restart, a post Discord refuses, and one whose outcome is unknown, never sent again. One server per case.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	Question,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	refused,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { type ConnectorId, ConnectorKind } from "../connector-kind.ts";
import { DiscordConnectors } from "../connectors.ts";
import { GENERAL, GUILD, HOUR, NOW, pluginCopy, RELEASES, TOKEN, WORLD } from "./connector-world.ts";
import { FAKE_APPLICATION, FakeDiscord, type PostBody } from "./fake-discord.ts";

/** The original bot after token rotation, with unchanged access. */
const ROTATED = { token: "same-bot-new-token", application: FAKE_APPLICATION, name: "Pi Bot", joined: true } as const;

/** A different bot, deliberately given the same name and access. */
const REPLACEMENT = {
	token: "replacement-bot-token",
	application: "998877665544332211",
	name: "Pi Bot",
	joined: true,
} as const;

let plugin: string;
let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let connector: ConnectorId;
let optedIn: SessionId;
let discord: FakeDiscord;

beforeEach(async () => {
	discord = await FakeDiscord.start({ ...WORLD, others: [ROTATED, REPLACEMENT] });
	process.env.PI_DISCORD_API_URL = discord.api;
	process.env.PI_DISCORD_GATEWAY_URL = discord.gateway;
	plugin = await pluginCopy();
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	// A token is kept in Pi's vault, which a new Pi makes a moment after its start.
	const { thing: vault } = await t.host.get(OneThing, { kind: FileVaultKind.name }, context);
	await until(vault, (id) => id !== "", within("Pi's vault", context));
});

afterEach(async () => {
	await t?.close(context);
	await discord?.close();
	if (plugin !== undefined) await rm(plugin, { recursive: true, force: true });
	delete process.env.PI_DISCORD_API_URL;
	delete process.env.PI_DISCORD_GATEWAY_URL;
});

it("posts what a person confirmed, once, as the bot, and nothing before", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Hi **all**" });
	const { request, input } = await asked();
	assert.deepEqual(input, {
		connector,
		bot: "Pi Bot",
		botId: FAKE_APPLICATION,
		serverName: "Test server",
		channel: GENERAL,
		channelName: "general",
		text: "Hi **all**",
		names: [],
	});
	assert.deepEqual(posted(), [], "nothing is posted before the answer");
	assert.deepEqual(await postAt(request), { kind: "open" }, "nor for an open question, asked past the tool");
	assert.deepEqual(posted(), []);
	await confirm(request, { channel: GENERAL, text: "Hi **all**" });
	const answer = await answerIn(session);
	assert.match(answer, /"posted":true/);
	assert.match(answer, new RegExp(`https://discord.com/channels/${GUILD}/${GENERAL}/[0-9]+`));
	const { nonce, ...body } = posted()[0]!;
	assert.ok(nonce !== undefined && nonce.length <= 25);
	assert.deepEqual(body, {
		content: "Hi **all**",
		enforce_nonce: true,
		allowed_mentions: { parse: [], users: [], roles: [], replied_user: false },
	});
	// Replay returns the already-recorded receipt even if the connector can no longer send as that bot.
	const receipt = await postAt(request);
	assert.equal(receipt.kind, "posted");
	await setToken(REPLACEMENT.token);
	assert.deepEqual(await postAt(request), receipt);
	assert.equal(posted().length, 1);
});

it("posts the text as the person edited it, pinging only whom that text mentions", async () => {
	const question = discord.write(GENERAL, NOW - HOUR, "Ann", { content: "When?" });
	const session = await sessionPosting({
		channel: GENERAL,
		text: "Soon <@90000000000000066> <@&700000000000000001> @everyone",
		replyTo: question,
	});
	const { request, input } = await asked();
	assert.deepEqual(input.replyTo, { message: question, author: "Ann", text: "When?" });
	assert.deepEqual(input.names, [
		{ mention: "<@90000000000000066>", name: "@Bob" },
		{ mention: "<@&700000000000000001>", name: "@Team" },
	]);
	const text = "Tomorrow, <@90000000000000065> @here";
	await confirm(request, { channel: GENERAL, replyTo: question, text });
	assert.match(await answerIn(session), /Tomorrow/);
	const [body] = posted();
	assert.equal(body!.content, text);
	assert.deepEqual(body!.message_reference, { message_id: question, fail_if_not_exists: true });
	assert.deepEqual(body!.allowed_mentions, {
		parse: ["everyone"],
		users: ["90000000000000065"],
		roles: [],
		replied_user: false,
	});
});

it("posts nothing when the person declines, and tells the agent what they said", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Hi" });
	const { request } = await asked();
	await asOwner(async (ctx) => (await ctx.get(Request, { request })).decline!({ why: "Not yet" }, ctx));
	assert.match(await answerIn(session), /"posted":false,"why":"declined","said":"Not yet"/);
	assert.deepEqual(posted(), []);
});

it("refuses answers naming another destination or bot, and ignores approvals for other questions", async () => {
	await sessionPosting({ channel: GENERAL, text: "Hi" });
	const { request } = await asked();
	await assert.rejects(confirm(request, { channel: RELEASES, text: "Hi" }));
	await assert.rejects(confirm(request, { channel: GENERAL, text: "Hi", replyTo: "1" }));
	await assert.rejects(confirm(request, { channel: GENERAL, text: "Hi", botId: REPLACEMENT.application }));
	const by = { kind: "person", person: owner.person } as const;
	const other = await asServer(async (ctx) =>
		(await ctx.get(Things, {})).raise(
			{ type: Question.name, input: { question: "Post it?" }, why: "", workspace: pi, by },
			ctx,
		),
	);
	await asOwner(async (ctx) =>
		(await ctx.get(Request, { request: other.request })).answer!({ answer: { text: "Yes" } }, ctx),
	);
	await refused(postAt(other.request), "invalid");
	assert.deepEqual(posted(), []);
});

it("does not give a different session the status or decline note of a Discord request", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Hi" });
	const { request } = await asked();
	const other = await asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const input = { workspace: pi, name: "Other", input: {}, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx)).workspace);
	});
	const otherConnector = await makeConnector(other);
	await setToken(TOKEN, other, otherConnector);
	const worker = await t.client({ kind: "worker", session: other }, context);
	await worker.root(async (ctx) => {
		const ref = withTicks(await ctx.get(ConnectorKind.contract, { workspace: other, thing: otherConnector }), "use")!;
		// Prove the worker holds the connector so a connector refusal cannot masquerade as request scoping.
		assert.equal((await ref.listServers({}, ctx)).bot, "Pi Bot");
		await refused(ref.post({ request }, ctx), "forbidden");
		await asOwner(async (personCtx) =>
			(await personCtx.get(Request, { request })).decline!({ why: "Private to this session" }, personCtx),
		);
		await refused(ref.post({ request }, ctx), "forbidden");
	}, context);
	assert.match(await answerIn(session), /Private to this session/);
	assert.deepEqual(posted(), []);
});

it("refuses Discord calls from another session even if explicitly given Use on the connector", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Hi" });
	const { request } = await asked();
	const other = await asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const input = { workspace: pi, name: "Other", input: {}, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx)).workspace);
	});
	await asOwner(async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: session }), "share")!;
		await share.setRole({ party: { kind: "agent", session: other }, role: "viewer", thing: connector }, ctx);
	});
	const worker = await t.client({ kind: "worker", session: other }, context);
	const before = discord.requests.length;
	await worker.root(async (ctx) => {
		const ref = withTicks(await ctx.get(ConnectorKind.contract, { workspace: session, thing: connector }), "use")!;
		await assert.rejects(ref.listServers({}, ctx), /connector in your own session/);
	}, context);
	assert.equal(discord.requests.length, before);
	await asOwner(async (ctx) => (await ctx.get(Request, { request })).decline!({}, ctx));
	await answerIn(session);
});

it("does not post as a replacement bot, even when it has the same name and access", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Hi" });
	const { request } = await asked();
	await setToken(REPLACEMENT.token);

	// The still-open card confirms the original bot. Only the server sees the replacement credential.
	await confirm(request, { channel: GENERAL, text: "Hi" });
	assert.match(await answerIn(session), /bot no longer matches this approval/);
	assert.deepEqual(posted(), []);
});

it("keeps an approval valid when the same bot gets a new token", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Hi" });
	const { request } = await asked();
	// Discord no longer accepts the old token, so a successful send must use the new one.
	await setToken(ROTATED.token);
	discord.revokeToken(TOKEN);
	await confirm(request, { channel: GENERAL, text: "Hi" });
	assert.match(await answerIn(session), /"posted":true/);
	assert.equal(posted().length, 1);
});

it("posts once when the question is answered after a restart", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Late" });
	const { request } = await asked();
	t = await t.restart(context);
	assert.deepEqual(posted(), []);
	await confirm(request, { channel: GENERAL, text: "Late" });
	assert.match(await answerIn(session), /"posted":true/);
	assert.deepEqual(
		posted().map((body) => body.content),
		["Late"],
	);
});

it("says what the bot lacks when Discord refuses the post", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Hi" });
	const { request } = await asked();
	discord.refuse(/messages$/, 403, { message: "Missing Permissions", code: 50013 });
	await confirm(request, { channel: GENERAL, text: "Hi" });
	assert.match(await answerIn(session), /Send Messages/);
	assert.deepEqual(posted(), []);
});

it("never sends one again whose outcome is unknown", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Hi" });
	const { request } = await asked();
	discord.refuse(/messages$/, 0, {});
	await confirm(request, { channel: GENERAL, text: "Hi" });
	assert.match(await answerIn(session), /may or may not have been posted/);
	await assert.rejects(postAt(request), /may or may not have been posted/);
	assert.deepEqual(posted(), []);
});

it("does not retry a server error or release the send claim", async () => {
	const session = await sessionPosting({ channel: GENERAL, text: "Hi" });
	const { request } = await asked();
	// The server error may hide a successful send; a later refusal cannot make replay safe.
	discord.refuse(/messages$/, 502, {}, 1);
	discord.refuse(/messages$/, 403, { message: "Missing Permissions", code: 50013 }, 1);
	await confirm(request, { channel: GENERAL, text: "Hi" });
	assert.match(await answerIn(session), /may or may not have been posted/);
	await assert.rejects(postAt(request), /may or may not have been posted/);
	assert.equal(discord.requests.filter((each) => each === `POST /channels/${GENERAL}/messages`).length, 1);
});

/** What was posted to Discord. */
const posted = (): readonly PostBody[] => discord.bodies;

/** What the server answers whoever asks it to post request `request`, past the tool. */
function postAt(request: RequestId) {
	return asServer(async (ctx) => (await ctx.get(DiscordConnectors, {})).post({ connector, request }, ctx));
}

/** A session in Pi whose agent asks to post `post`, then answers "Done."; its run under way. */
async function sessionPosting(post: { channel: string; text: string; replyTo?: string }): Promise<SessionId> {
	const code = `return await tools.badlogic__discord__connector__post(${JSON.stringify(post)});`;
	const provider = await testModelProvider(
		t,
		{ workspace: pi, by: owner, script: [callAnswer("codemode", { code }), "Done."] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const session = await asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name: "Errands", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	});
	optedIn = session;
	connector = await makeConnector(session);
	await setToken(TOKEN);
	await asOwner(async (ctx) => {
		const send = withTicks(await mainOf(session, ctx), "send")!;
		await send.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	return session;
}

/** The post's result as the agent got it, once `session`'s agent is done. */
async function answerIn(session: SessionId): Promise<string> {
	return asOwner(async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		const done = (view: ConversationView | null) =>
			view?.entries.some((entry) => entry.kind === "pi.assistant" && wordsOf(entry) === "Done.") ?? false;
		const view = (await until(
			read.view,
			(now) => done(now as ConversationView | null),
			within("the agent's answer", ctx),
		)) as ConversationView;
		const results = view.entries.filter((entry) => entry.kind === "pi.tool-result");
		return results.map(wordsOf).join("\n");
	});
}

/** An entry's words. */
function wordsOf(entry: ConversationView["entries"][number]): string {
	const message = entry.model?.[0];
	if (message?.role !== "assistant" && message?.role !== "toolResult") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** `session`'s main conversation, as the caller of `ctx` holds it. */
async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** The question the owner is asked now, waited for in their Inbox, with what it shows. */
function asked() {
	return asOwner(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const revision = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				// biome-ignore lint/suspicious/noExplicitAny: the request's input, read by its fields.
				if (row !== undefined) return { request: row.request, input: row.input as any };
				await until(inbox.revision, (now) => now !== revision, within("the question", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
}

/** The owner confirms a post through the connector in `request`: there, this text. */
async function confirm(
	request: RequestId,
	post: { readonly channel: string; readonly text: string; readonly replyTo?: string; readonly botId?: string },
): Promise<void> {
	await asOwner(async (ctx) =>
		(await ctx.get(Request, { request })).answer!({ answer: { connector, botId: FAKE_APPLICATION, ...post } }, ctx),
	);
}

/** The opted-in session's own connector, made by a person. */
async function makeConnector(workspace: WorkspaceId): Promise<ConnectorId> {
	const by = { kind: "person", person: owner.person } as const;
	return asServer(
		async (ctx) =>
			(await makeThing(await ctx.get(Things, {}), ConnectorKind, { workspace, name: "Discord", input: {}, by }, ctx))
				.thing,
	);
}

/** Changes the connector's credential through its Settings contract. */
async function setToken(token: string, workspace: WorkspaceId = optedIn, thing = connector): Promise<void> {
	await asOwner(async (ctx) => {
		const ref = await ctx.get(ConnectorKind.contract, { workspace, thing });
		await withTicks(ref, "edit")!.setToken({ token }, ctx);
	});
}

function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

async function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(owner, context)).root(fn, context);
}
