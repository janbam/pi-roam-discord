// The Discord connector's Settings part and status line, and the question before a post, on page stand-ins. Settings:
// one next-step card by how the connector stands (set up: the bot's own steps and the token's field; a refused token;
// Message Content Intent off; no server yet: the invite link to open or to copy, and who can add the bot; ready), its
// servers, its token replaced, who can read what, Discord asked when it opens and when the person comes back; a reader
// sees no card or field. The question: where, as whom, in reply to what, the exact text, whom it mentions; Post, Edit
// and Decline.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { type RequestFormProps, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ChannelId } from "../channel-id.ts";
import { ConnectorKind, type ConnectorServer, type ConnectorStatus, type PostDraft } from "../connector-kind.ts";
import {
	CONNECTOR_SETTINGS_READ,
	CONNECTOR_STATUS_READ,
	ConnectorSettings,
	ConnectorStatusLine,
} from "../connector-settings.tsx";
import { PostDescription, PostForm } from "../post-form.tsx";
import type { ConfirmedPost } from "../post-request.ts";

const pi = ids.workspace("pi");
const connector = ids.thing("c1", ConnectorKind);
const APP = "123456789012345678";
const INVITE = `https://discord.com/oauth2/authorize?client_id=${APP}&scope=bot&permissions=0`;
const BOT_PAGE = `https://discord.com/developers/applications/${APP}/bot`;
const CONNECTED: ConnectorStatus = {
	kind: "connected",
	user: "Pi Bot",
	application: APP,
	content: true,
	publicBot: true,
};
const SERVERS: ConnectorServer[] = [
	{ server: "500000000000000001", name: "Test server" },
	{ server: "500000000000000002", name: "Other server" },
];

/** The connector as the stand-in serves it. */
type State = {
	readonly status: ConnectorStatus;
	readonly token: boolean;
	readonly servers: readonly ConnectorServer[];
};

const NEW: State = { status: { kind: "no-token" }, token: false, servers: [] };
const RUNNING: State = { status: CONNECTED, token: true, servers: SERVERS };

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The members the page never calls. */
const unused = async (): Promise<never> => {
	throw new Error("the page calls no agents' member");
};
const AGENTS_ONLY = {
	listServers: unused,
	listChannels: unused,
	listThreads: unused,
	listArchivedThreads: unused,
	search: unused,
	readMessages: unused,
	draftPost: unused,
	post: unused,
};

/** The page with `state`'s connector in Pi, its reader holding `ticks`; each check answers `checked`, once given. */
async function opened(ticks: string[], state: State, checked?: State): Promise<PageStandIns> {
	const status = standInValue(state.status);
	const token = standInValue<boolean>(state.token);
	const servers = standInValue([...state.servers]);
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: connector, kind: ConnectorKind.name, name: "Discord", ticks }],
			},
			serve: [
				standIn(ConnectorKind, ({ self }) => ({
					active: () => token.watch(self),
					status: () => status.watch(self),
					token: () => token.watch(self),
					servers: () => servers.watch(self),
					check: async () => {
						if (checked !== undefined) {
							status.set(checked.status);
							servers.set([...checked.servers]);
						}
						return null;
					},
					// What only the agents' tools call.
					...AGENTS_ONLY,
					setToken: async () => {
						token.set(true);
						status.set(CONNECTED);
						return null;
					},
				})),
			],
		},
		context,
	);
	page.render(<Settings />);
	return page;
}

/** The Settings part and the status line, held as their host holds them. */
function Settings() {
	const hold = useThing(ConnectorKind, pi, connector, [...CONNECTOR_SETTINGS_READ, ...CONNECTOR_STATUS_READ]);
	if (hold.kind !== "ready") return null;
	const props = { readOnly: false, kept: null, route: NO_ROUTE, thing: connector, workspace: pi } as const;
	return (
		<>
			<ConnectorStatusLine held={hold.held} {...props} />
			<ConnectorSettings held={hold.held} {...props} />
		</>
	);
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The calls the page made of `method`, by their arguments. */
const calls = (on: PageStandIns, method: string) =>
	on.log.calls.filter((call) => call.method === method).map((call) => call.args);

/** An element by selector, once drawn. */
async function drawn<E extends Element>(selector: string): Promise<E> {
	return waitFor(() => {
		const found = document.querySelector<E>(selector);
		assert.ok(found, selector);
		return found;
	});
}

/** The page's words. */
const words = () => document.body.textContent ?? "";

/** Action `name`'s link: its address and whether it opens a new tab. */
async function linkOf(name: string): Promise<[string, string]> {
	const link = await drawn<HTMLAnchorElement>(`[data-discord-action="${name}"]`);
	return [link.href, link.target];
}

describe("the connector's Settings", () => {
	it("walks a new one to its token: the bot's steps, Public Bot left on, and who will read what", async () => {
		const on = await opened(["read", "edit"], NEW);
		await drawn('[data-discord-step="setup"]');
		assert.deepEqual(await linkOf("portal"), ["https://discord.com/developers/applications", "_blank"]);
		assert.match(words(), /Message Content Intent/);
		assert.match(words(), /Leave Public Bot switched on/);
		const access = (await drawn("[data-discord-access]")).textContent ?? "";
		assert.match(access, /can read every channel the bot sees/);
		assert.match(access, /Direct messages, servers without the bot and private threads/);
		const field = await drawn<HTMLInputElement>("[data-discord-token-field]");
		assert.equal(field.type, "password");
		await on.user.type(field, " secret-token ");
		await on.user.click(document.querySelector<HTMLElement>("[data-discord-save-token]")!);
		await waitFor(() => assert.deepEqual(calls(on, "setToken"), [{ token: "secret-token" }]));
		// Saved: the next step takes over, the token gone from the page.
		await drawn('[data-discord-step="invite"]');
		assert.equal(document.documentElement.outerHTML.includes("secret-token"), false);
		assert.deepEqual(on.errors, []);
	});

	it("has the bot added to a server: the link to open or copy, and an admin asked where one is none", async () => {
		const on = await opened(["read", "edit"], { ...RUNNING, servers: [] });
		await drawn('[data-discord-step="invite"]');
		assert.deepEqual(await linkOf("invite"), [INVITE, "_blank"]);
		const who = (await drawn("[data-discord-invite-who]")).textContent ?? "";
		assert.match(who, /needs the Manage Server permission/);
		assert.match(who, /An admin of the server has to add your bot: copy the invite link and send it to them/);
		assert.equal(document.querySelector("[data-discord-private-bot]"), null);
		await on.user.click(await drawn<HTMLElement>('[data-discord-action="copy-invite"]'));
		assert.equal(await navigator.clipboard.readText(), INVITE);
		assert.match(words(), /Connected as Pi Bot · in no server yet/);
	});

	it("says that nobody else can add a bot that is not public", async () => {
		await opened(["read", "edit"], { ...RUNNING, servers: [], status: { ...CONNECTED, publicBot: false } });
		const warned = await drawn("[data-discord-private-bot]");
		assert.match(warned.textContent ?? "", /only its owner can add it/);
		assert.equal(warned.querySelector("a")?.href, BOT_PAGE);
	});

	it("asks for the Message Content intent, and asks Discord again on demand", async () => {
		const on = await opened(["read", "edit"], { ...RUNNING, status: { ...CONNECTED, content: false } });
		await drawn('[data-discord-step="intents"]');
		assert.deepEqual(await linkOf("bot-page"), [BOT_PAGE, "_blank"]);
		assert.match(words(), /Message Content Intent is off/);
		await waitFor(() => assert.equal(calls(on, "check").length, 1));
		await on.user.click(await drawn<HTMLElement>('[data-discord-action="check-again"]'));
		await waitFor(() => assert.equal(calls(on, "check").length, 2));
	});

	it("shows the servers, another server's invite, and a new token's field once it is ready", async () => {
		const on = await opened(["read", "edit"], RUNNING);
		await drawn('[data-discord-step="ready"]');
		assert.match((await drawn('[data-discord-servers="2"]')).textContent ?? "", /Test server.*Other server/);
		assert.match(words(), /Connected as Pi Bot · in 2 servers/);
		assert.deepEqual(await linkOf("invite"), [INVITE, "_blank"]);
		await on.user.type(
			await drawn<HTMLInputElement>("[data-discord-replace-field] input, input[data-discord-replace-field]"),
			"new-token",
		);
		await on.user.click(await drawn<HTMLElement>("[data-discord-replace-token]"));
		await waitFor(() => assert.deepEqual(calls(on, "setToken"), [{ token: "new-token" }]));
	});

	it("asks Discord when it opens and when the person comes back to it", async () => {
		const on = await opened(["read", "edit"], { ...RUNNING, status: { kind: "unchecked" }, servers: [] }, RUNNING);
		await drawn('[data-discord-step="ready"]');
		assert.equal(calls(on, "check").length, 1);
		await waitFor(() => {
			// One while the first is still out asks nothing more.
			window.dispatchEvent(new Event("focus"));
			assert.ok(calls(on, "check").length > 1);
		});
	});

	it("asks for a new token when Discord refused it", async () => {
		await opened(["read", "edit"], {
			token: true,
			servers: [],
			status: { kind: "failed", why: "token", detail: "" },
		});
		await drawn('[data-discord-step="token"]');
		assert.ok(document.querySelector("[data-discord-token-field]"));
		assert.equal(document.querySelector("[data-discord-replace-field]"), null);
		assert.match(words(), /Discord refused the token/);
	});

	it("shows a reader how it stands and its servers, and no card or field", async () => {
		await opened(["read"], RUNNING);
		await drawn('[data-discord-servers="2"]');
		for (const each of ["[data-discord-step]", "[data-discord-replace-field]", '[data-discord-action="invite"]'])
			assert.equal(document.querySelector(each), null, each);
	});
});

describe("the question before a post", () => {
	const DRAFT: PostDraft = {
		connector,
		bot: "Pi Bot",
		botId: "112233445566778899",
		serverName: "Test server",
		channel: "100000000000000001" as ChannelId,
		channelName: "general",
		replyTo: { message: "7", author: "Ann", text: "When?" },
		text: "Soon, **really**\n<@8> @everyone",
		names: [{ mention: "<@8>", name: "@Bob" }],
	};

	/** The form asked about `DRAFT`, what it answered and how often it declined. */
	async function asked(more: Partial<RequestFormProps<PostDraft, ConfirmedPost>> = {}) {
		const on = await opened(["read"], RUNNING);
		const answers: ConfirmedPost[] = [];
		const declines: number[] = [];
		const props = {
			input: DRAFT,
			status: "open",
			canAnswer: true,
			refreshing: false,
			pending: false,
			failed: false,
			answer: async (value: ConfirmedPost) => void answers.push(value),
			decline: async () => void declines.push(1),
			...more,
			// The host's other fields: the form reads none of them.
		} as unknown as RequestFormProps<PostDraft, ConfirmedPost>;
		on.render(
			<>
				<h1>
					<PostDescription input={DRAFT} />
				</h1>
				<PostForm {...props} />
			</>,
		);
		await waitFor(() => assert.match(document.querySelector("h1")?.textContent ?? "", /Post to/));
		return { on, answers, declines };
	}

	it("shows where, as whom, in reply to what, the exact text and whom it mentions; Post confirms just that", async () => {
		const { on, answers } = await asked();
		assert.equal(document.querySelector("h1")?.textContent, "Post to #general in Test server?");
		assert.match((await drawn("[data-discord-post-as]")).textContent ?? "", /as the bot Pi Bot, not as you/);
		assert.match((await drawn("[data-discord-post-reply]")).textContent ?? "", /In reply to Ann: When\?/);
		assert.equal((await drawn("[data-discord-post-text]")).textContent, DRAFT.text);
		assert.match((await drawn("[data-discord-post-pings]")).textContent ?? "", /Mentions: @Bob, @everyone$/);
		await on.user.click(await drawn<HTMLElement>("[data-discord-post-confirm]"));
		assert.deepEqual(answers, [
			{ connector, botId: DRAFT.botId, channel: DRAFT.channel, replyTo: "7", text: DRAFT.text },
		]);
	});

	it("shows both recipients when two Discord IDs have the same display name", async () => {
		await asked({
			input: {
				...DRAFT,
				text: "<@8> <@!8> <@9>",
				names: [
					{ mention: "<@8>", name: "@Bob" },
					{ mention: "<@9>", name: "@Bob" },
				],
			},
		});
		assert.match(
			(await drawn("[data-discord-post-pings]")).textContent ?? "",
			/Mentions: @Bob \(<@8>\), @Bob \(<@9>\)$/,
		);
	});

	it("posts the text as edited, never a blank or too long one, and undoes the edits", async () => {
		const { on, answers } = await asked();
		const button = (name: string) => document.querySelector<HTMLButtonElement>(`[data-discord-post-${name}]`)!;
		await on.user.click(button("edit"));
		const field = await drawn<HTMLTextAreaElement>("textarea");
		assert.equal(field.value, DRAFT.text);
		await on.user.clear(field);
		assert.equal(button("confirm").disabled, true);
		await on.user.type(field, "Tomorrow");
		await waitFor(() => assert.equal(document.querySelector("[data-discord-post-pings]"), null));
		await on.user.click(button("edit"));
		assert.equal((await drawn("[data-discord-post-text]")).textContent, DRAFT.text);
		await on.user.click(button("edit"));
		const again = await drawn<HTMLTextAreaElement>("textarea");
		await on.user.clear(again);
		await on.user.type(again, "Tomorrow");
		await on.user.click(button("confirm"));
		assert.deepEqual(
			answers.map((each) => each.text),
			["Tomorrow"],
		);
	});

	it("explains why a legacy approval cannot post and still allows declining it", async () => {
		const { on, answers, declines } = await asked({ input: { ...DRAFT, botId: undefined } });
		assert.match(document.body.textContent ?? "", /Ask for a new approval/);
		assert.equal((await drawn<HTMLButtonElement>("[data-discord-post-confirm]")).disabled, true);
		await on.user.click(await drawn<HTMLElement>("[data-discord-post-decline]"));
		assert.deepEqual([answers.length, declines.length], [0, 1]);
	});

	it("declines", async () => {
		const { on, answers, declines } = await asked();
		await on.user.click(await drawn<HTMLElement>("[data-discord-post-decline]"));
		assert.deepEqual([answers.length, declines.length], [0, 1]);
	});

	it("shows someone who may not answer the text without buttons, and nothing once it is settled", async () => {
		await asked({ canAnswer: false });
		await drawn("[data-discord-post-text]");
		assert.equal(document.querySelector("[data-discord-post-confirm]"), null);
		await page?.close(context);
		await asked({ status: "resolved" });
		assert.equal(document.querySelector("[data-discord-post]"), null);
	});
});
