import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "tsdown";

// aat 跑在打了出处补丁的 @asciidoctor/core 上（patches/，pnpm patchedDependencies）。补丁只在本仓库安装时生效，
// 所以把 core 打进 dist：装 aat 的人拿到的就是这一份。浏览器入口照 core 自己的 rollup 配置，从 src/browser.js
// 打包，并换掉两个只在 Node 下可用的模块。
const coreSource = dirname(
	fileURLToPath(import.meta.resolve("@asciidoctor/core")),
);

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

function browserStub(
	name: string,
	matches: (id: string) => boolean,
	code: string,
) {
	const stubId = `\0aat-browser-stub:${name}`;
	return {
		name: `aat-browser-stub-${name}`,
		resolveId: (id: string) => (matches(id) ? stubId : null),
		load: (id: string) => (id === stubId ? code : null),
	};
}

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
		alias: { "@asciidoctor/core": join(coreSource, "browser.js") },
		plugins: [
			browserStub(
				"template-converter",
				(id) => id.endsWith("/converter/template.js"),
				'export class TemplateConverter { static async create() { throw new Error("TemplateConverter is not supported in browser environments") } }',
			),
			browserStub(
				"highlightjs-build",
				(id) => id.endsWith("/syntaxHighlighter/highlightjs-build.js"),
				"export const buildEngine = { supported: false }",
			),
		],
	},
]);
