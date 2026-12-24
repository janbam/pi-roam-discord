// Hosts the session-local connector and the approval request. No gateway, relay, or inbound Discord hooks.
import {
	type Ctx,
	defineFacet,
	forbidden,
	type PiRoamPrincipal,
	SessionRequests,
	ThingPlace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ConnectorKind } from "./connector-kind.ts";
import { type ConnectorView, DiscordConnectors, serveConnectors } from "./connectors.ts";
import { discordPlugin } from "./plugin.ts";
import { PostRequest } from "./post-request.ts";

/** The session a person opted in. Moving a Thing never transfers its opt-in. */
const Origin = discordPlugin.thingValue(ConnectorKind, "connector-origin", {
	version: 1,
	schema: WorkspaceId,
	empty: "" as WorkspaceId,
});

/** What a connector shows before its token is saved. */
const NO_CONNECTOR: ConnectorView = { status: { kind: "no-token" }, token: false, servers: [] };

/** Refuse a connector outside a session, including after a move. */
async function requireSession(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const { kind } = await ctx.get(WorkspaceKindOf, { workspace });
	if (kind.value !== SessionWorkspace.name) throw forbidden("discord: create and use connectors inside a session");
}

export default defineFacet((host, self) => {
	serveConnectors(host);
	serveRequestTypes(self, [PostRequest]);
	thingServer(host, ConnectorKind, {
		values: [Origin],
		implement: ({ thing: connector, workspace, caller, self }) => {
			const connectors = self.get(DiscordConnectors, {});
			const origin = Origin.at(self, connector);
			const view = () =>
				self.derive([origin.value, connectors.views], ([home, views]) =>
					home === workspace ? (views[connector] ?? NO_CONNECTOR) : NO_CONNECTOR,
				);
			// Check the thing's live home, not just the workspace from which the caller opened it.
			const local = async (ctx: Ctx<PiRoamPrincipal>) => {
				const place = await ctx.get(ThingPlace, { thing: connector });
				if (
					place.workspace.value !== workspace ||
					(ctx.principal?.kind === "worker" && ctx.principal.session !== workspace)
				) {
					throw forbidden("discord: use only the connector in your own session");
				}
				// A moved connector cannot reuse its credential in a different session, even with Admin.
				if (origin.value.value !== workspace) {
					throw forbidden("discord: the connector belongs to another session; create a new connector here");
				}
				return connectors;
			};
			return {
				active: () =>
					self.derive(
						[view()],
						([current]) => caller.kind === "agent" && caller.session === workspace && current.token,
					),
				status: () => self.derive([view()], ([now]) => now.status),
				token: () => self.derive([view()], ([now]) => now.token),
				servers: () => self.derive([view()], ([now]) => now.servers),
				check: async (_args, ctx) => (await local(ctx)).check({ connector }, ctx),
				setToken: async ({ token }, ctx) => {
					if (ctx.principal?.kind !== "person") throw forbidden("discord: a person must save the bot token");
					return (await local(ctx)).setToken({ connector, token }, ctx);
				},
				listServers: async (_args, ctx) => (await local(ctx)).listServers({ connector }, ctx),
				listChannels: async (args, ctx) => (await local(ctx)).listChannels({ connector, args }, ctx),
				listThreads: async (args, ctx) => (await local(ctx)).listThreads({ connector, args }, ctx),
				listArchivedThreads: async (args, ctx) => (await local(ctx)).listArchivedThreads({ connector, args }, ctx),
				search: async (args, ctx) => (await local(ctx)).search({ connector, args }, ctx),
				readMessages: async (args, ctx) => (await local(ctx)).readMessages({ connector, args }, ctx),
				draftPost: async (args, ctx) => (await local(ctx)).draftPost({ connector, args }, ctx),
				post: async ({ request }, ctx) => {
					// Before touching the server-only outcome, require this worker's own Discord request.
					const principal = ctx.principal;
					if (principal?.kind !== "worker") throw forbidden("discord: only a session worker can request a send");
					const requests = await ctx.get(SessionRequests, { session: principal.session });
					const { type } = await requests.read({ request }, ctx);
					if (type !== PostRequest.name) throw forbidden("discord: this is not a Discord post request");
					return (await local(ctx)).post({ connector, request }, ctx);
				},
			};
		},
		making: async ({ thing, workspace, by }, ctx) => {
			if (by.kind !== "person") throw forbidden("discord: a person must opt in a session");
			await requireSession(workspace, ctx);
			await Origin.start(thing, workspace, ctx);
		},
		/** Its rows go with it (its token's secret goes with the thing); safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(DiscordConnectors, {})).clear({ connector: thing }, ctx);
		},
	});
});
