// The Discord plugin's texts people read: its ticks' labels, its kinds' titles, the bot's Settings part (the next step's
// card, the channels, the bot's own rows) and its status line; the connector's Settings part and status line; and the
// question before a post.

import { discordPlugin } from "./plugin.ts";

export const messages = discordPlugin.messages({
	en: {
		kindTitle: "Discord bot",
		tickRead: "Read",
		tickEdit: "Edit",
		// The status line.
		statusOff: "Switched off",
		statusNoToken: "Not set up yet",
		statusConnecting: "Connecting to Discord…",
		statusConnected: (user: string) => `Connected as ${user}`,
		statusServers: (count: number) => (count === 1 ? "in 1 server" : `in ${count} servers`),
		statusNoServer: "in no server yet",
		statusToken: "Discord refused the token.",
		statusIntents: "Waiting for the Message Content intent.",
		statusFix: "Fix it in Discord",
		statusOther: (detail: string) => `Can't connect to Discord (${detail})`,
		// The next step: no token yet.
		setupTitle: "Set up your Discord bot",
		setupIntro: "A Discord bot is an app you make in Discord. It takes three steps; Pi does the rest.",
		setupStep1:
			"Open the Discord Developer Portal and sign in. Press New Application, give it a name (people see it as the bot's name), and create it.",
		openPortal: "Open the Discord Developer Portal",
		setupStep2:
			"In your new application, open Bot in the menu on the left. Press Reset Token and copy the token it shows: Discord shows it only once. On the same page, under Privileged Gateway Intents, switch on Message Content Intent and press Save Changes.",
		setupStep3: "Paste the token here and save it:",
		tokenPlaceholder: "Paste the bot token",
		saveToken: "Save token",
		// The next step: Discord refused the intents.
		intentsTitle: "One more switch in Discord",
		intentsBody:
			"Discord lets the bot read what people write only with Message Content Intent switched on. The button opens the bot's page in Discord: under Privileged Gateway Intents, switch on Message Content Intent and press Save Changes.",
		turnOnIntent: "Turn on Message Content Intent",
		openBotPage: "Open the bot's page in Discord",
		intentsWaiting: "Waiting for Discord… The bot connects by itself once the intent is on.",
		// The next step: Discord refused the token.
		tokenTitle: "Discord refused the token",
		tokenBody:
			"The token was mistyped or has been reset since. On the bot's page in Discord, press Reset Token, copy the new token and paste it here.",
		// The next step: connecting, switched off, another failure.
		connectingTitle: "Connecting to Discord…",
		connectingBody: "This takes a few seconds.",
		offTitle: "The bot is switched off",
		offBody: "Switched off, it is offline in Discord and answers nobody.",
		switchOn: "Switch it on",
		otherTitle: "Can't connect to Discord",
		otherBody: (detail: string) => `Discord said: ${detail}`,
		tryAgain: "Try again",
		// The next step: connected, in no server yet.
		inviteTitle: "The bot is connected: now add it to a Discord server",
		invite: "Add the bot to a Discord server",
		inviteAnother: "Add the bot to another server",
		inviteStep1:
			"Discord opens in a new tab and asks which server to add the bot to. Pick one in the list: it lists the servers where you may add bots (you need the Manage Server permission there; a server you made yourself always works).",
		inviteStep2: "Leave the permissions as they are and press Authorize.",
		inviteStep3: "Come back here: the server's channels show up below by themselves within a few seconds.",
		inviteNoServer: "No server of your own yet? In Discord, press + at the bottom of the server list to make one.",
		// The next step: channels to switch on.
		channelsTitle: "Switch on the channels the bot should answer in",
		channelsBody:
			"The bot answers everyone who writes in a channel you switch on. Each such channel gets a session of its own in this place, where you can follow the conversation; each thread in it gets a subagent of that session.",
		readyTitle: "All set",
		readyBody: (channels: string) =>
			`The bot answers in ${channels}. Write something there to try it: once it answered, the channel's row below opens its session.`,
		channelUnseen: "The bot doesn't see this channel now",
		droppedSessions: (count: number) =>
			count === 1
				? "The old bot's channel session stays in Pi; it is no longer bridged."
				: `The old bot's ${count} channel sessions stay in Pi; they're no longer bridged.`,
		// The bot's own rows.
		bot: "Bot",
		token: "Token",
		tokenSaved: "Saved",
		tokenNone: "None yet",
		replaceToken: "Replace the token",
		removeToken: "Remove token",
		enabled: "Connected to Discord",
		enabledHint: "Off: the bot goes offline and answers nobody.",
		channels: "Channels",
		// The connector.
		connectorTitle: "Discord connector",
		tickUse: "Use",
		connectorHidden: "Disabled here: agents here and below can't search or read Discord.",
		connectorChecking: "Checking with Discord…",
		connectorContentOff: "Message Content Intent is off.",
		connectorSetupTitle: "Let your agents search and read Discord",
		connectorSetupIntro:
			"Agents here and below read Discord through a bot, an app you make in Discord. It takes three steps, then the bot is added to a server.",
		connectorPublicBot:
			"Leave Public Bot switched on (on the same page) if someone else will add the bot to a server: switched off, only you can add it.",
		connectorAccess:
			"Everyone whose agents use this connector can read every channel the bot sees. Which channels it sees is up to the Discord server's admins. Direct messages, servers without the bot and private threads it wasn't added to aren't covered.",
		connectorPosts: "Agents post as the bot, and only after a person confirmed the text.",
		connectorInviteTitle: "Now add the bot to a Discord server",
		connectorInvite: "Add to a Discord server",
		connectorInviteAnother: "Add to another Discord server",
		copyInvite: "Copy the invite link",
		copied: "Copied",
		inviteWho: "Adding it needs the Manage Server permission in that Discord server.",
		inviteAdmin:
			"Not an admin there? An admin of the server has to add your bot: copy the invite link and send it to them. They open it, pick the server and press Authorize.",
		invitePrivate:
			"Public Bot is switched off for this bot, so only its owner can add it. Switch it on on the bot's page in Discord before you send the link to an admin.",
		connectorInviteBack: "Come back here: the server shows up by itself.",
		checkAgain: "Check again",
		connectorContentTitle: "Switch on Message Content Intent",
		connectorContentBody:
			"Without it, Discord gives the bot messages without their text. On the bot's page, under Privileged Gateway Intents, switch on Message Content Intent and press Save Changes, then come back here.",
		connectorReadyTitle: "Ready",
		connectorReadyBody: "Ask an agent here or below, for example: “What did I miss in #general since yesterday?”",
		servers: "Servers",
		// The question before a post.
		postTitle: "Post to Discord",
		postWhere: (channel: string, server: string) => `Post to #${channel} in ${server}?`,
		postThread: (thread: string, channel: string, server: string) =>
			`Post to the thread “${thread}” of #${channel} in ${server}?`,
		postAs: (bot: string) => `It appears as the bot ${bot}, not as you.`,
		postReplyTo: (author: string) => `In reply to ${author}:`,
		postPings: (names: string) => `Mentions: ${names}`,
		postText: "Message",
		postEmpty: "Write something to post.",
		postTooLong: (max: number) => `Discord takes at most ${max} characters.`,
		postUnbound: "This older approval does not identify the bot. Ask for a new approval.",
		postFailed: "Your answer didn't go through. Try again.",
		post: "Post",
		postEdit: "Edit",
		postUndo: "Undo edits",
		postDecline: "Decline",
	},
	de: {
		kindTitle: "Discord-Bot",
		tickRead: "Lesen",
		tickEdit: "Bearbeiten",
		statusOff: "Ausgeschaltet",
		statusNoToken: "Noch nicht eingerichtet",
		statusConnecting: "Verbinde mit Discord…",
		statusConnected: (user: string) => `Verbunden als ${user}`,
		statusServers: (count: number) => (count === 1 ? "auf 1 Server" : `auf ${count} Servern`),
		statusNoServer: "noch auf keinem Server",
		statusToken: "Discord hat das Token abgelehnt.",
		statusIntents: "Warte auf den Message Content Intent.",
		statusFix: "In Discord beheben",
		statusOther: (detail: string) => `Keine Verbindung zu Discord (${detail})`,
		setupTitle: "Richte deinen Discord-Bot ein",
		setupIntro: "Ein Discord-Bot ist eine App, die du in Discord anlegst. Drei Schritte, den Rest macht Pi.",
		setupStep1:
			"Öffne das Discord Developer Portal und melde dich an. Drücke New Application, gib ihr einen Namen (so heißt der Bot für alle) und lege sie an.",
		openPortal: "Discord Developer Portal öffnen",
		setupStep2:
			"Öffne in der neuen Anwendung links im Menü Bot. Drücke Reset Token und kopiere das angezeigte Token: Discord zeigt es nur einmal. Schalte auf derselben Seite unter Privileged Gateway Intents den Message Content Intent ein und drücke Save Changes.",
		setupStep3: "Füge das Token hier ein und speichere es:",
		tokenPlaceholder: "Bot-Token einfügen",
		saveToken: "Token speichern",
		intentsTitle: "Noch ein Schalter in Discord",
		intentsBody:
			"Nur mit eingeschaltetem Message Content Intent lässt Discord den Bot lesen, was Leute schreiben. Der Knopf öffnet die Seite des Bots in Discord: Schalte unter Privileged Gateway Intents den Message Content Intent ein und drücke Save Changes.",
		turnOnIntent: "Message Content Intent einschalten",
		openBotPage: "Seite des Bots in Discord öffnen",
		intentsWaiting: "Warte auf Discord… Der Bot verbindet sich von selbst, sobald der Intent an ist.",
		tokenTitle: "Discord hat das Token abgelehnt",
		tokenBody:
			"Das Token war falsch oder wurde inzwischen neu gesetzt. Drücke auf der Seite des Bots in Discord Reset Token, kopiere das neue Token und füge es hier ein.",
		connectingTitle: "Verbinde mit Discord…",
		connectingBody: "Das dauert ein paar Sekunden.",
		offTitle: "Der Bot ist ausgeschaltet",
		offBody: "Ausgeschaltet ist er in Discord offline und antwortet niemandem.",
		switchOn: "Einschalten",
		otherTitle: "Keine Verbindung zu Discord",
		otherBody: (detail: string) => `Discord sagt: ${detail}`,
		tryAgain: "Erneut versuchen",
		inviteTitle: "Der Bot ist verbunden: Füge ihn jetzt einem Discord-Server hinzu",
		invite: "Bot einem Discord-Server hinzufügen",
		inviteAnother: "Bot einem weiteren Server hinzufügen",
		inviteStep1:
			"Discord öffnet sich in einem neuen Tab und fragt, welchem Server der Bot hinzugefügt wird. Wähle einen aus der Liste: Sie zeigt die Server, auf denen du Bots hinzufügen darfst (dafür brauchst du dort das Recht Server verwalten; ein selbst angelegter Server geht immer).",
		inviteStep2: "Lass die Berechtigungen, wie sie sind, und drücke Autorisieren.",
		inviteStep3: "Komm hierher zurück: Die Kanäle des Servers erscheinen unten von selbst in ein paar Sekunden.",
		inviteNoServer:
			"Noch keinen eigenen Server? Drücke in Discord unten in der Serverliste auf +, um einen anzulegen.",
		channelsTitle: "Schalte die Kanäle ein, in denen der Bot antworten soll",
		channelsBody:
			"Der Bot antwortet allen, die in einem eingeschalteten Kanal schreiben. Jeder solche Kanal bekommt eine eigene Sitzung an diesem Ort, in der du das Gespräch verfolgen kannst; jeder Thread darin einen Subagenten dieser Sitzung.",
		readyTitle: "Fertig",
		readyBody: (channels: string) =>
			`Der Bot antwortet in ${channels}. Schreib dort etwas, um es auszuprobieren: Sobald er geantwortet hat, öffnet die Zeile des Kanals unten seine Sitzung.`,
		channelUnseen: "Der Bot sieht diesen Kanal gerade nicht",
		droppedSessions: (count: number) =>
			count === 1
				? "Die Kanal-Sitzung des alten Bots bleibt in Pi; sie ist nicht mehr verbunden."
				: `Die ${count} Kanal-Sitzungen des alten Bots bleiben in Pi; sie sind nicht mehr verbunden.`,
		bot: "Bot",
		token: "Token",
		tokenSaved: "Gespeichert",
		tokenNone: "Noch keines",
		replaceToken: "Token ersetzen",
		removeToken: "Token entfernen",
		enabled: "Mit Discord verbunden",
		enabledHint: "Aus: Der Bot ist offline und antwortet niemandem.",
		channels: "Kanäle",
		connectorTitle: "Discord-Konnektor",
		tickUse: "Verwenden",
		connectorHidden: "Hier deaktiviert: Agenten hier und darunter können Discord weder durchsuchen noch lesen.",
		connectorChecking: "Frage bei Discord nach…",
		connectorContentOff: "Der Message Content Intent ist aus.",
		connectorSetupTitle: "Lass deine Agenten Discord durchsuchen und lesen",
		connectorSetupIntro:
			"Agenten hier und darunter lesen Discord über einen Bot, eine App, die du in Discord anlegst. Drei Schritte, dann kommt der Bot auf einen Server.",
		connectorPublicBot:
			"Lass Public Bot (auf derselben Seite) eingeschaltet, wenn jemand anderes den Bot einem Server hinzufügen soll: Ausgeschaltet kannst nur du ihn hinzufügen.",
		connectorAccess:
			"Alle, deren Agenten diesen Konnektor verwenden, können jeden Kanal lesen, den der Bot sieht. Welche Kanäle er sieht, bestimmen die Admins des Discord-Servers. Direktnachrichten, Server ohne den Bot und private Threads, zu denen er nicht hinzugefügt wurde, sind nicht dabei.",
		connectorPosts: "Agenten schreiben als der Bot, und nur nachdem jemand den Text bestätigt hat.",
		connectorInviteTitle: "Füge den Bot jetzt einem Discord-Server hinzu",
		connectorInvite: "Einem Discord-Server hinzufügen",
		connectorInviteAnother: "Einem weiteren Discord-Server hinzufügen",
		copyInvite: "Einladungslink kopieren",
		copied: "Kopiert",
		inviteWho: "Zum Hinzufügen brauchst du auf dem Discord-Server das Recht Server verwalten.",
		inviteAdmin:
			"Du bist dort kein Admin? Dann muss ein Admin des Servers deinen Bot hinzufügen: Kopiere den Einladungslink und schick ihn hin. Der Admin öffnet ihn, wählt den Server und drückt Autorisieren.",
		invitePrivate:
			"Public Bot ist für diesen Bot ausgeschaltet, also kann nur sein Besitzer ihn hinzufügen. Schalte es auf der Seite des Bots in Discord ein, bevor du den Link an einen Admin schickst.",
		connectorInviteBack: "Komm hierher zurück: Der Server erscheint von selbst.",
		checkAgain: "Erneut prüfen",
		connectorContentTitle: "Schalte den Message Content Intent ein",
		connectorContentBody:
			"Ohne ihn gibt Discord dem Bot Nachrichten ohne Text. Schalte auf der Seite des Bots unter Privileged Gateway Intents den Message Content Intent ein, drücke Save Changes und komm hierher zurück.",
		connectorReadyTitle: "Fertig",
		connectorReadyBody:
			"Frag einen Agenten hier oder darunter, zum Beispiel: „Was habe ich seit gestern in #general verpasst?“",
		servers: "Server",
		postTitle: "Auf Discord schreiben",
		postWhere: (channel: string, server: string) => `In #${channel} auf ${server} schreiben?`,
		postThread: (thread: string, channel: string, server: string) =>
			`In den Thread „${thread}“ von #${channel} auf ${server} schreiben?`,
		postAs: (bot: string) => `Die Nachricht erscheint als der Bot ${bot}, nicht als du.`,
		postReplyTo: (author: string) => `Als Antwort auf ${author}:`,
		postPings: (names: string) => `Erwähnt: ${names}`,
		postText: "Nachricht",
		postEmpty: "Schreib etwas, das gesendet werden soll.",
		postTooLong: (max: number) => `Discord nimmt höchstens ${max} Zeichen.`,
		postUnbound: "Diese ältere Freigabe identifiziert den Bot nicht. Bitte um eine neue Freigabe.",
		postFailed: "Deine Antwort kam nicht an. Versuch es noch einmal.",
		post: "Senden",
		postEdit: "Bearbeiten",
		postUndo: "Änderungen verwerfen",
		postDecline: "Ablehnen",
	},
});
