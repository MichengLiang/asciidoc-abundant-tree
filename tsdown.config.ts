import { defineConfig } from "tsdown";
import {
	patchedCoreBrowserAlias,
	patchedCoreBrowserStubs,
} from "./scripts/patched-core.ts";

// 补丁只在本仓库安装时生效，所以把 core 打进 dist：装 aat 的人拿到的就是这一份（scripts/patched-core.ts）。
// core 的模块放进单独的分块，只含 core 模块的分块（含按需加载的转换器）文件名以 asciidoctor-core- 开头：浏览器
// 冒烟测试按导入方放行 core 里按需加载的 node: 导入，aat 自己的代码仍不许带。
const fromCore = (id: string) => /[/]@asciidoctor\+core@/.test(id);
const coreChunk = {
	codeSplitting: { groups: [{ name: "asciidoctor-core", test: fromCore }] },
	chunkFileNames: (chunk: { name: string; moduleIds: string[] }) =>
		!chunk.name.startsWith("asciidoctor-core") &&
		chunk.moduleIds.length > 0 &&
		chunk.moduleIds.every(fromCore)
			? "asciidoctor-core-[name]-[hash].mjs"
			: "[name]-[hash].mjs",
};

export default defineConfig([
	{
		entry: ["src/index.ts", "src/cli.ts"],
		dts: true,
		clean: true,
		format: ["esm"],
		platform: "node",
		deps: { alwaysBundle: ["@asciidoctor/core"] },
		outputOptions: coreChunk,
	},
	{
		entry: ["src/browser.ts"],
		dts: true,
		clean: false,
		format: ["esm"],
		fixedExtension: true,
		platform: "browser",
		deps: { alwaysBundle: ["@asciidoctor/core"] },
		outputOptions: coreChunk,
		alias: patchedCoreBrowserAlias,
		plugins: patchedCoreBrowserStubs,
	},
]);
