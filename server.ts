// The Discord plugin on the server: the bridge (`bridge.ts`), the relay each bridged session's worker reports to, and
// the bot kind, whose state and methods are its bot's slice of the bridge; the connectors (`connectors.ts`), the
// connector kind, whose state and methods are its connector's, and the question before a post (`post-request.ts`). The
// things layer admits callers to each connector; posting also checks which session owns the request.

import {
	type Admission,
	allow,
	constant,
	defineFacet,
	deny,
	forbidden,
	type PiRoamPrincipal,
	type SessionId,
	SessionRequests,
} from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveBridge } from "./bridge.ts";
import { ConnectorKind } from "./connector-kind.ts";
import { type ConnectorView, DiscordConnectors, serveConnectors } from "./connectors.ts";
import { BotKind } from "./contract.ts";
import { type BotView, DiscordBridge } from "./own.server.ts";
import { DiscordRelay } from "./own.ts";
import { PostRequest } from "./post-request.ts";

/** What a bot shows before the bridge has its row (a make under way). */
const NONE: BotView = { status: { kind: "no-token" }, token: false, application: "", enabled: true, channels: [] };

/** What a connector shows before its token is saved. */
const NO_CONNECTOR: ConnectorView = { status: { kind: "no-token" }, token: false, servers: [] };

const OWN_WORKER: Admission<Record<string, never>> = allow({});
const NOT_OWN: Admission<never> = deny("discord: a session's own worker only");

export default defineFacet((host, self) => {
	serveBridge(host);
	serveConnectors(host);
	serveRequestTypes(self, [PostRequest]);
	host.serve(
		DiscordRelay,
		({ session }, _principal, _admitted, self) => {
			const bridge = self.get(DiscordBridge, {});
			return {
				bridge: self.derive([bridge.sessions], ([sessions]) => sessions[session] ?? null),
				ended: async (report, ctx) => {
					await bridge.ended({ session, report }, ctx);
					return null;
				},
				sendFile: (file, ctx) => bridge.sendFile({ session, ...file }, ctx),
			};
		},
		{
			admit: ({ session }: { readonly session: SessionId }, principal: PiRoamPrincipal) =>
				constant(principal.kind === "worker" && principal.session === session ? OWN_WORKER : NOT_OWN),
		},
	);
	thingServer(host, BotKind, {
		implement: ({ thing, self }) => {
			const bridge = self.get(DiscordBridge, {});
			// One slice for every member a caller is given, declared by whichever builder runs first.
			let view: ReturnType<typeof slice> | undefined;
			const slice = () => self.derive([bridge.bots], ([bots]) => bots[thing] ?? NONE);
			const own = () => {
				view ??= slice();
				return view;
			};
			return {
				status: () => self.derive([own()], ([now]) => now.status),
				token: () => self.derive([own()], ([now]) => now.token),
				application: () => self.derive([own()], ([now]) => now.application),
				enabled: () => self.derive([own()], ([now]) => now.enabled),
				channels: () => self.derive([own()], ([now]) => now.channels),
				setToken: ({ token }, ctx) => bridge.setToken({ bot: thing, token }, ctx),
				removeToken: (_args, ctx) => bridge.removeToken({ bot: thing }, ctx),
				setEnabled: ({ enabled }, ctx) => bridge.setEnabled({ bot: thing, enabled }, ctx),
				switchChannel: ({ channel, on }, ctx) => bridge.switchChannel({ bot: thing, channel, on }, ctx),
			};
		},
		/** The bot's row, before the commit that makes it: its sessions go where it was made, for its maker. */
		making: async ({ thing, workspace, by }, ctx) => {
			const owner = by.kind === "person" ? { owner: by.person } : {};
			await (await ctx.get(DiscordBridge, {})).made({ bot: thing, workspace, ...owner }, ctx);
		},
		/** Its rows go with it (its token's secret goes with the thing); safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(DiscordBridge, {})).clear({ bot: thing }, ctx);
		},
	});
	thingServer(host, ConnectorKind, {
		implement: ({ thing: connector, self }) => {
			const connectors = self.get(DiscordConnectors, {});
			const view = () => self.derive([connectors.views], ([views]) => views[connector] ?? NO_CONNECTOR);
			return {
				status: () => self.derive([view()], ([now]) => now.status),
				token: () => self.derive([view()], ([now]) => now.token),
				servers: () => self.derive([view()], ([now]) => now.servers),
				check: (_args, ctx) => connectors.check({ connector }, ctx),
				setToken: ({ token }, ctx) => connectors.setToken({ connector, token }, ctx),
				listServers: (_args, ctx) => connectors.listServers({ connector }, ctx),
				listChannels: (args, ctx) => connectors.listChannels({ connector, args }, ctx),
				listThreads: (args, ctx) => connectors.listThreads({ connector, args }, ctx),
				listArchivedThreads: (args, ctx) => connectors.listArchivedThreads({ connector, args }, ctx),
				search: (args, ctx) => connectors.search({ connector, args }, ctx),
				readMessages: (args, ctx) => connectors.readMessages({ connector, args }, ctx),
				draftPost: (args, ctx) => connectors.draftPost({ connector, args }, ctx),
				post: async ({ request }, ctx) => {
					// Before touching the server-only outcome, require this worker's own Discord request.
					const principal = ctx.principal;
					if (principal?.kind !== "worker") throw forbidden("discord: only a session worker can request a send");
					const requests = await ctx.get(SessionRequests, { session: principal.session });
					const { type } = await requests.read({ request }, ctx);
					if (type !== PostRequest.name) throw forbidden("discord: this is not a Discord post request");
					return connectors.post({ connector, request }, ctx);
				},
			};
		},
		/** Its rows go with it (its token's secret goes with the thing); safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(DiscordConnectors, {})).clear({ connector: thing }, ctx);
		},
	});
});
