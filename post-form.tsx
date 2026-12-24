// The form of the question before a post (`PostRequest`), in the conversation's card and the Inbox alike: where the
// message goes, that it appears as the bot, what it replies to, its exact text, and whom it mentions; Post, Edit and
// Decline. Edit makes the text a field in place; Post sends what is shown then, and the server posts exactly that.
// Discord's words are drawn as plain text, never as Markdown or links. Once settled the card says who did, and the form
// is gone.

import { Blockquote, Button, Field, Notice, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { MESSAGE_MAX } from "./discord/chunks.ts";
import { messages } from "./messages.ts";
import type { PostRequest } from "./post-request.ts";

/** The form's props: what is asked, and what a person confirms. */
type Props = RequestFormProps<Static<typeof PostRequest.input>, Static<typeof PostRequest.answer>>;

/** The question's line in the card, the Inbox row and the sheet: where the message would go. */
export function PostDescription({ input }: Pick<Props, "input">) {
	const { t } = useMessages(messages);
	const { channelName, parentName, serverName } = input;
	return parentName === undefined
		? t("postWhere", channelName, serverName)
		: t("postThread", channelName, parentName, serverName);
}

/** Text as it is written, its lines kept. */
const AS_WRITTEN = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } as const;

/** The form (see the file's head). */
export function PostForm({ input, status, canAnswer, refreshing, pending, failed, answer, decline }: Props) {
	const { t } = useMessages(messages);
	/** The text as the person edits it; `undefined`: not edited. */
	const [edited, setEdited] = useState<string>();
	if (status !== "open") return null;
	const { connector, bot, botId, channel, replyTo } = input;
	const text = edited ?? input.text;
	// A legacy draft stays readable and dismissible but cannot authorize a send.
	const problem =
		botId === undefined
			? t("postUnbound")
			: text.trim() === ""
				? t("postEmpty")
				: text.length > MESSAGE_MAX
					? t("postTooLong", MESSAGE_MAX)
					: undefined;
	const pings = pingsIn(text, input.names);
	const blocked = pending || refreshing || !canAnswer;
	const post = () => {
		if (blocked || problem !== undefined) return;
		// Approve the account behind the displayed name, not just its mutable label.
		void answer({ connector, botId, channel, text, ...(replyTo === undefined ? {} : { replyTo: replyTo.message }) });
	};
	return (
		<Stack align="stretch" data-discord-post="" gap="small">
			<Text data-discord-post-as="">{t("postAs", bot)}</Text>
			{replyTo !== undefined && (
				<Text data-discord-post-reply="" style={AS_WRITTEN}>
					{`${t("postReplyTo", replyTo.author)} ${replyTo.text}`}
				</Text>
			)}
			{edited === undefined ? (
				<Blockquote data-discord-post-text="" style={AS_WRITTEN}>
					{text}
				</Blockquote>
			) : (
				<Field.Root invalid={problem !== undefined}>
					<TextArea
						aria-label={t("postText")}
						data-discord-post-field=""
						disabled={pending}
						onValueChange={setEdited}
						rows={6}
						value={text}
					/>
				</Field.Root>
			)}
			{pings.length > 0 && (
				<Notice.Root data-discord-post-pings="" live={false} semantic="information">
					<Notice.Icon />
					<Notice.Title>{t("postPings", pings.join(", "))}</Notice.Title>
				</Notice.Root>
			)}
			{problem !== undefined && <ErrorLine text={problem} />}
			{failed && <ErrorLine text={t("postFailed")} />}
			{(canAnswer || refreshing) && (
				<Stack align="end">
					<Stack align="center" direction="row" gap="small" wrap="wrap">
						<Button
							data-discord-post-decline=""
							disabled={blocked}
							hierarchy="tertiary"
							onClick={() => void decline()}
						>
							{t("postDecline")}
						</Button>
						<Button
							data-discord-post-edit=""
							disabled={blocked || botId === undefined}
							hierarchy="secondary"
							onClick={() => setEdited(edited === undefined ? input.text : undefined)}
						>
							{t(edited === undefined ? "postEdit" : "postUndo")}
						</Button>
						<Button
							data-discord-post-confirm=""
							disabled={blocked || problem !== undefined}
							hierarchy="primary"
							onClick={post}
							pending={pending}
						>
							{t("post")}
						</Button>
					</Stack>
				</Stack>
			)}
		</Stack>
	);
}

/** Whom the send can ping, once per Discord ID; show IDs when display names collide. */
function pingsIn(text: string, names: Props["input"]["names"]): string[] {
	// Only explicit user and role mentions can ping; the send disables broadcast mentions.
	const known = new Map(names.map(({ mention, name }) => [mention, name]));
	const mentions = new Set((text.match(/<@[!&]?[0-9]+>/g) ?? []).map((mention) => mention.replace("<@!", "<@")));
	const labels = new Map<string, number>();
	for (const mention of mentions) {
		const label = known.get(mention) ?? mention;
		labels.set(label, (labels.get(label) ?? 0) + 1);
	}

	// Identical display names are not the same recipient.
	return [...mentions].map((mention) => {
		const label = known.get(mention) ?? mention;
		return labels.get(label) === 1 ? label : `${label} (${mention})`;
	});
}
