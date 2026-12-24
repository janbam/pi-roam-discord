// The invite installs only the bot, without assigning server-wide permissions.

import assert from "node:assert/strict";
import { it } from "node:test";
import { inviteUrl } from "../discord/invite.ts";

it("links Discord's bot flow for the application", () => {
	assert.equal(
		inviteUrl("123456789012345678"),
		"https://discord.com/oauth2/authorize?client_id=123456789012345678&scope=bot&permissions=0",
	);
});
