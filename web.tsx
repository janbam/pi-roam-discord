// The connector Settings and approval card. No bridge UI is registered.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ForumIcon, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { ConnectorKind } from "./connector-kind.ts";
import {
	CONNECTOR_SETTINGS_READ,
	CONNECTOR_STATUS_READ,
	ConnectorSettings,
	ConnectorStatusLine,
} from "./connector-settings.tsx";
import { messages } from "./messages.ts";
import { PostDescription, PostForm } from "./post-form.tsx";
import { PostRequest } from "./post-request.ts";

export default defineFacet((_host, self) => {
	thingPage(self, ConnectorKind, {
		title: messages.message("connectorTitle"),
		icon: ForumIcon,
		views: [],
		configuration: true,
		settings: { component: ConnectorSettings, read: CONNECTOR_SETTINGS_READ },
		status: { component: ConnectorStatusLine, read: CONNECTOR_STATUS_READ },
		hiddenLine: messages.message("connectorHidden"),
	});
	// Kept mounted through a reread, so an edit under way isn't lost.
	requestForm(self, PostRequest, PostForm, {
		title: messages.message("postTitle"),
		icon: ForumIcon,
		description: PostDescription,
		keepDraft: true,
	});
	self.contribute(Translations, messages.translations);
});
