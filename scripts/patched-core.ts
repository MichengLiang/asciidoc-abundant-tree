import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// aat 跑在打了出处补丁的 @asciidoctor/core 上（patches/，pnpm patchedDependencies）。补丁改的是 core 的 src/；core 发布的
// 浏览器包（build/browser）是预先打好的，没有补丁。所以凡是从 aat 源码出发为浏览器打包的地方（tsdown 的浏览器入口、
// apps/projection-teacher 的 Vite），都照 core 自己的 rollup 配置从 src/browser.js 打包，并换掉两个只在 Node 下可用的模块。
export const coreSource = dirname(
	fileURLToPath(import.meta.resolve("@asciidoctor/core")),
);

export const patchedCoreBrowserAlias = {
	"@asciidoctor/core": join(coreSource, "browser.js"),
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

export const patchedCoreBrowserStubs = [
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
];
