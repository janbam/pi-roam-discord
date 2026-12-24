// The only Discord worker contribution: on-demand tools for a session's own connector, never a relay.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveConnectorTools } from "./connector-tools.ts";

export default defineFacet((_host, self) => {
	serveConnectorTools(self);
});
