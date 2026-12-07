import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import {
	patchedCoreBrowserAlias,
	patchedCoreBrowserStubs,
} from "../../scripts/patched-core.ts";

const browserEntry = fileURLToPath(
	new URL("../../src/browser.ts", import.meta.url),
);

export default defineConfig({
	plugins: [react(), ...patchedCoreBrowserStubs],
	resolve: {
		alias: {
			"asciidoc-abundant-tree/browser": browserEntry,
			// aat 的源码要配打了出处补丁的 core（scripts/patched-core.ts）。
			...patchedCoreBrowserAlias,
		},
	},
	server: {
		host: "127.0.0.1",
	},
});
