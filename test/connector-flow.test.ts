// The connector's Settings and a post's question on a real server and page with a stand-in Discord: the token pasted,
// the bot added to a server (seen once the person comes back), ready; then an agent asks to post, and the owner edits
// the text on the card in the conversation and posts it. A browser test: it runs only with `CHROMIUM_BIN`; with
// `DISCORD_SHOTS` naming a folder it leaves a screenshot of each step there.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { ConnectorKind } from "../connector-kind.ts";
import { GENERAL, HOUR, NOW, pluginCopy, TOKEN, WORLD } from "./connector-world.ts";
import { FakeDiscord } from "./fake-discord.ts";

const SHOTS = process.env.DISCORD_SHOTS;

/** Builds a server and a page: about 10 s alone, far more under load. */
const BROWSER = { timeout: 600_000, skip: process.env.CHROMIUM_BIN === undefined ? "no CHROMIUM_BIN" : false };

it("walks a new connector to its server, and posts an agent's message as the person edited it", BROWSER, async () => {
	const discord = await FakeDiscord.start({ ...WORLD, joined: false, publicBot: false });
	process.env.PI_DISCORD_API_URL = discord.api;
	const question = discord.write(GENERAL, NOW - HOUR, "Ann", { content: "When does it ship?" });
	const plugin = await pluginCopy();
	const page = await openPage(
		{
			plugins: [plugin, TEST_MODEL_PROVIDER],
			as: (server, ctx) => owner(server, ctx),
			viewport: { width: 1100, height: 1500, phone: false },
		},
		context,
	);
	const b = page.browser;
	const shot = async (name: string) => {
		if (SHOTS !== undefined) await b.screenshot(join(SHOTS, `${name}.png`));
	};
	try {
		const t = page.server;
		const by = { kind: "person", person: page.as.person } as const;
		const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const post = { channel: GENERAL, text: "On Friday, **promised** @everyone", replyTo: question };
		const code = `return await tools.badlogic__discord__connector__post(${JSON.stringify(post)});`;
		const provider = await testModelProvider(
			t,
			{ workspace: pi, by: page.as, script: [callAnswer("codemode", { code }), "Done."] },
			context,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const session = await t.host.root(async (ctx) => {
			const input = { workspace: pi, name: "Errands", input: { model }, by };
			return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx)).workspace);
		}, context);
		const connector = await t.host.root(async (ctx) => {
			const input = { workspace: session, name: "Discord", input: {}, by };
			return (await makeThing(await ctx.get(Things, {}), ConnectorKind, input, ctx)).thing;
		}, context);
		await page.open(`/w/${pi}/${session}/-/~side/pi.coding.session-settings/thing/${connector}?app=pi.coding.app`);
		await b.wait(`document.querySelector('[data-discord-step="setup"]') !== null`);
		await shot("connector-1-setup");
		await b.type("[data-discord-token-field]", TOKEN);
		await b.click("[data-discord-save-token]");
		await b.wait(`document.querySelector('[data-discord-step="invite"]') !== null`);
		await shot("connector-2-invite");
		discord.join();
		await b.click('[data-discord-action="check-again"]');
		await b.wait(`document.querySelector('[data-discord-step="ready"]') !== null`);
		await shot("connector-3-ready");

		await (await t.client(page.as, context)).root(async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
			const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
			const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
			const send = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "send")!;
			const input = { parts: ["Tell Ann when it ships."], whenBusy: "steer", requestId: uuidv7() } as const;
			await send.submit({ ...input, parts: [...input.parts] }, ctx);
		}, context);
		await page.open(`/at/w/${session}?app=pi.coding.app`);
		await b.wait(`document.querySelector("[data-discord-post-confirm]:not([disabled])") !== null`);
		await shot("connector-4-question");
		assert.deepEqual(discord.bodies, []);
		await b.click("[data-discord-post-edit]");
		await b.wait(`document.querySelector("[data-discord-post] textarea") !== null`);
		await b.type("[data-discord-post] textarea", " Really.");
		await shot("connector-5-edited");
		await b.click("[data-discord-post-confirm]");
		await discord.until((posted) => posted.length > 0);
		await b.wait(`document.querySelector("[data-discord-post]") === null`);
		await shot("connector-6-posted");
		assert.match(discord.posted[0]!.content, /Really\./);
	} finally {
		await page.close(context);
		await discord.close();
		await rm(plugin, { recursive: true, force: true });
		delete process.env.PI_DISCORD_API_URL;
	}
});
