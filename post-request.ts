// The question a person answers before anything is posted to Discord (`badlogic.discord.post`): this text, there, as
// the bot. The agents' `post` raises it from its call and waits (`notice: false`: its settlement wakes that call); its
// card shows in the conversation and in the Inbox (`post-form.tsx`). The answer is what gets posted, whole: the
// connector, bot ID, channel and reply target as asked (checked by the server when it is given), and the text,
// which the person may have edited. The server posts from that stored answer only (`connectors.ts`). Data only: every
// facet imports it.

import { invalid, obj, opt, participant, type Static, str } from "@earendil-works/pi-roam/v1";
import { ChannelId } from "./channel-id.ts";
import { PostDraft, Snowflake } from "./connector-kind.ts";
import { MESSAGE_MAX } from "./discord/chunks.ts";
import { messages } from "./messages.ts";
import { discordPlugin } from "./plugin.ts";

/** What a person confirmed: exactly what is posted. */
export const ConfirmedPost = obj({
	connector: str(),
	botId: opt(Snowflake),
	channel: ChannelId,
	replyTo: opt(Snowflake),
	text: str({ min: 1, max: MESSAGE_MAX }),
});

/** What a person confirmed (see `ConfirmedPost`). */
export type ConfirmedPost = Static<typeof ConfirmedPost>;

/** Post this to Discord? A person in the session (Participant or above) answers; the first answer settles it. */
export const PostRequest = discordPlugin.request("post", {
	version: 2,
	input: PostDraft,
	answer: ConfirmedPost,
	// Keep old cards readable without guessing which account they approved. Roam checks the migrated values.
	migrate: { input: (old) => old as Static<typeof PostDraft>, answer: (old) => old as ConfirmedPost },
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("postTitle"),
	describe: ({ channelName, serverName, bot, text }) =>
		`Post to #${channelName} (${serverName}) as the bot ${bot}: ${text.slice(0, 200)}`,
	waiting: "Waiting for a person to confirm the post",
	validateAnswer: (asked, answer) => {
		// Neither an old card nor an answer that changes the sender can approve a post.
		if (asked.botId === undefined || answer.botId !== asked.botId)
			throw invalid("args", "discord: this approval does not identify the drafted bot; ask for a new approval");
		if (
			answer.connector !== asked.connector ||
			answer.channel !== asked.channel ||
			answer.replyTo !== asked.replyTo?.message
		)
			throw invalid("args", "discord: the answer names another place than the one asked about");
		if (answer.text.trim() === "")
			throw invalid("args", "discord: nothing to post", { message: messages.message("postEmpty") });
	},
});
