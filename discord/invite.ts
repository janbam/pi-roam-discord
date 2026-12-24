// Discord setup links. A guild install requests no role permissions; the admin selects the channels separately.

/** The Discord Developer Portal's list of applications. */
export const PORTAL_URL = "https://discord.com/developers/applications";

/** The Developer Portal's Bot page of application `application` (its token, its intents); the list when unknown. */
export function botPageUrl(application: string): string {
	return isSnowflake(application) ? `${PORTAL_URL}/${application}/bot` : PORTAL_URL;
}

/** The link that adds application `application`'s bot to a server, without granting a server-wide permission. */
export function inviteUrl(application: string): string {
	const query = new URLSearchParams({ client_id: application, scope: "bot", permissions: "0" });
	return `https://discord.com/oauth2/authorize?${query}`;
}

/** Whether `id` reads as a Discord id (a snowflake's digits). */
export function isSnowflake(id: string): boolean {
	return /^[0-9]{17,20}$/.test(id);
}
